import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { Location } from '@angular/common';
import { BookingService } from '../../services/booking.service';
import { ApiService } from '../../services/api.service';
import { ResponsiveService } from '../../services/responsive.service';
import { Subscription } from 'rxjs';
import { partnerPlan, planRank, planBadgeClass } from '../../services/plan-badge';

/**
 * Chef selection: same workflow as catering partners (vendor-selection).
 * After the menu is chosen, every chef is priced for that menu at their cooking price per
 * person (Admin > My Menu & Prices), with their discounts and offers. The customer picks one
 * primary chef and up to two alternates; the order is priced at the primary chef's rates.
 */
@Component({
  selector: 'app-chef-selection',
  templateUrl: './chef-selection.component.html',
  styleUrl: './chef-selection.component.scss'
})
export class ChefSelectionComponent implements OnInit, OnDestroy {
  static readonly MAX_ALTERNATES = 2;

  primaryChef: any = null;
  alternateChefs: any[] = [];
  chefs: any[] = [];
  isLoading = true;
  loadError = false;
  isMobile = false;
  toast = '';
  private toastTimer: any = null;
  private sub = new Subscription();

  constructor(
    private bookingService: BookingService,
    private apiService: ApiService,
    private router: Router,
    private location: Location,
    private responsiveService: ResponsiveService
  ) { }

  ngOnInit() {
    this.sub.add(this.responsiveService.isMobile$.subscribe(isMobile => this.isMobile = isMobile));
    this.fetchChefs();
  }

  ngOnDestroy() {
    this.sub.unsubscribe();
    clearTimeout(this.toastTimer);
  }

  // ── Booking context ──────────────────────────────────────────────────────
  private get booking(): any {
    return this.bookingService.getEventBooking();
  }

  /** Menu item ids the customer picked (menu page or event planner). */
  get selectedMenuIds(): number[] {
    const menu = this.booking.menuSelection || [];
    return [...new Set(menu.map((m: any) => Number(m.menu_item_id || m.id)).filter((n: number) => Number.isInteger(n) && n > 0))] as number[];
  }

  get selectedMenuCount(): number {
    return this.selectedMenuIds.length;
  }

  get hasMenu(): boolean {
    return this.selectedMenuCount > 0;
  }

  get guestCount(): number {
    return Math.max(Number(this.booking.totalMembers) || 0, 0);
  }

  get planDays(): number {
    return this.booking.mealPlan?.days?.length || 0;
  }

  get planMeals(): number {
    return (this.booking.mealPlan?.days || []).reduce((a: number, d: any) => a + d.meals.length, 0);
  }

  get heroSubtitle(): string {
    const b = this.booking;
    const days = b.mealPlan?.days || [];
    const f = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
    const when = days.length ? (days.length > 1 ? `${f(days[0].date)} – ${f(days[days.length - 1].date)}` : f(days[0].date)) : (b.eventDate ? f(b.eventDate) : '');
    return [b.eventName, when, this.hasMenu ? 'Cooking charges for your selected menu' : 'Pick your menu first to see prices'].filter(Boolean).join(' · ');
  }

  // ── Data ─────────────────────────────────────────────────────────────────
  fetchChefs() {
    this.isLoading = true;
    this.loadError = false;
    const servings = this.bookingService.hasMealPlan() ? this.bookingService.getMealPlanServings() : null;
    this.apiService.getChefs(this.selectedMenuIds, this.guestCount, servings).subscribe({
      next: (res: any) => {
        this.chefs = (res?.data || []).map((c: any) => this.shapeChef(c));
        if (this.hasMenu) {
          // Chefs who can cook the whole menu first, then higher subscription plans, then the lowest final total
          this.chefs.sort((a, b) => (Number(b.offersFullMenu) - Number(a.offersFullMenu))
            || (b.planRank - a.planRank) || (this.cost(a) - this.cost(b)));
        }
        this.restoreSelection();
        this.isLoading = false;
      },
      error: (err) => {
        console.error('Error fetching chefs:', err);
        this.loadError = true;
        this.isLoading = false;
      }
    });
  }

  private shapeChef(c: any) {
    const pricing = c.menu_pricing || null;
    const years = Number(c.experience);
    return {
      ...c,
      image: this.apiService.getImageUrl(c.display_url || c.image),
      menuPricing: pricing,
      summary: c.pricing_summary || null,
      pricePerPlate: pricing ? pricing.per_plate_total : null,
      offersFullMenu: !pricing || (pricing.missing || []).length === 0,
      menuNotSetUp: !!pricing && pricing.configured === false,
      cuisine: (c.cookingstyle || '').trim() || 'Multicuisine',
      experienceLabel: Number.isFinite(years) && years > 0 ? `${years}+ yrs` : '',
      rating: c.rating || '4.5',
      offers: c.offers || [],
      plan: partnerPlan(c),
      planRank: planRank(c)
    };
  }

  planBadgeClass = planBadgeClass;

  /** Total the customer pays this chef before fees (after discount when known). */
  cost(c: any): number {
    if (c.summary) return Number(c.summary.total_after_discount) || 0;
    return (Number(c.pricePerPlate) || 0) * Math.max(this.guestCount, 1);
  }

  /** Re-attach the chefs saved on the booking to the freshly priced list. */
  private restoreSelection() {
    const saved: any[] = this.booking.selectedChefs || [];
    const find = (s: any) => this.chefs.find(c => this.idOf(c) === this.idOf(s));
    const primary = saved[0] ? find(saved[0]) : null;
    this.primaryChef = primary && this.canBook(primary) ? primary : null;
    this.alternateChefs = saved.slice(1).map(find)
      .filter(c => c && this.canBook(c) && c !== this.primaryChef)
      .slice(0, ChefSelectionComponent.MAX_ALTERNATES);
    if (!this.primaryChef && this.alternateChefs.length) this.primaryChef = this.alternateChefs.shift();
  }

  // ── Selection ────────────────────────────────────────────────────────────
  idOf(c: any): number {
    return Number(c?.user_id ?? c?.id ?? c?.chef_id);
  }

  canBook(c: any): boolean {
    return !this.hasMenu || c.offersFullMenu !== false;
  }

  isPrimary(c: any): boolean {
    return !!this.primaryChef && this.idOf(this.primaryChef) === this.idOf(c);
  }

  isAlternate(c: any): boolean {
    return this.alternateChefs.some(a => this.idOf(a) === this.idOf(c));
  }

  alternateIndex(c: any): number {
    return this.alternateChefs.findIndex(a => this.idOf(a) === this.idOf(c));
  }

  get alternatesFull(): boolean {
    return this.alternateChefs.length >= ChefSelectionComponent.MAX_ALTERNATES;
  }

  /** Card click: first pick becomes primary, the next ones alternates; clicking again removes. */
  quickSelect(c: any) {
    if (!this.canBook(c)) return;
    if (this.isPrimary(c) || this.isAlternate(c)) { this.remove(c); return; }
    if (!this.primaryChef) this.setPrimary(c);
    else if (!this.alternatesFull) this.toggleAlternate(c);
    else this.showToast('You already have 2 alternates. Remove one to add another chef.');
  }

  setPrimary(c: any, event?: Event) {
    event?.stopPropagation();
    if (!this.canBook(c)) return;
    if (this.isPrimary(c)) return;
    const previous = this.primaryChef;
    this.alternateChefs = this.alternateChefs.filter(a => this.idOf(a) !== this.idOf(c));
    this.primaryChef = c;
    // The replaced primary moves to alternates when there is room.
    if (previous && !this.alternatesFull) this.alternateChefs = [...this.alternateChefs, previous];
    this.save();
    this.showToast(`${c.name} is your primary chef`);
  }

  toggleAlternate(c: any, event?: Event) {
    event?.stopPropagation();
    if (!this.canBook(c)) return;
    if (this.isAlternate(c)) { this.remove(c); return; }
    if (this.isPrimary(c)) return;
    if (!this.primaryChef) { this.setPrimary(c); return; }
    if (this.alternatesFull) { this.showToast('You can choose up to 2 alternate chefs.'); return; }
    this.alternateChefs = [...this.alternateChefs, c];
    this.save();
    this.showToast(`${c.name} added as alternate`);
  }

  remove(c: any, event?: Event) {
    event?.stopPropagation();
    if (this.isPrimary(c)) {
      // The first alternate steps up so the order always has a primary.
      this.primaryChef = this.alternateChefs[0] || null;
      this.alternateChefs = this.alternateChefs.slice(1);
    } else {
      this.alternateChefs = this.alternateChefs.filter(a => this.idOf(a) !== this.idOf(c));
    }
    this.save();
  }

  private save() {
    const all = this.primaryChef ? [this.primaryChef, ...this.alternateChefs] : [...this.alternateChefs];
    this.bookingService.updateEventBooking({ selectedChefs: all, serviceType: 'chef' });
  }

  // ── Offers ───────────────────────────────────────────────────────────────
  /** Send the customer back to the event page to raise the guest count, then return here. */
  addGuestsForOffer(guests: number, event?: Event) {
    event?.stopPropagation();
    const n = Math.floor(Number(guests) || 0);
    const eventId = this.booking.eventId;
    if (n <= 0 || !eventId) return;
    this.router.navigate(['/event-details', eventId], { queryParams: { returnTo: 'chef-selection', addGuests: n } });
  }

  private showToast(msg: string) {
    this.toast = msg;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast = '', 2200);
  }

  goBack() {
    this.location.back();
  }

  // ── Continue ─────────────────────────────────────────────────────────────
  proceed() {
    if (!this.primaryChef) return;
    this.save();
    const booking = this.booking;
    const menu = booking.menuSelection || [];
    if (!menu.length) {
      // No menu yet: plan the event first, the chefs stay selected.
      this.router.navigate(booking.eventId ? ['/event-planner', booking.eventId] : ['/events']);
      return;
    }
    // Re-price every dish at the primary chef's cooking price per person.
    const priceById = new Map<number, number>(
      (this.primaryChef.menuPricing?.items || []).map((i: any) => [Number(i.menu_item_id), Number(i.price)])
    );
    const repriced = menu.map((m: any) => {
      const id = Number(m.menu_item_id || m.id);
      const base = m.base_price !== undefined ? Number(m.base_price) : Number(m.price);
      return { ...m, base_price: base, price: priceById.has(id) ? priceById.get(id) : base };
    });
    this.bookingService.updateEventBooking({ serviceType: 'chef', menuSelection: repriced });
    this.router.navigate(['/cart']);
  }
}
