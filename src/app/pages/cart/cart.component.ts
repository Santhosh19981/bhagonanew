import { Component, OnInit, HostListener } from '@angular/core';
import { Router } from '@angular/router';
import { Location } from '@angular/common';
import { BookingService } from '../../services/booking.service';
import { ApiService } from '../../services/api.service';

@Component({
  selector: 'app-cart',
  templateUrl: './cart.component.html',
  styleUrl: './cart.component.scss'
})
export class CartComponent implements OnInit {
  eventBooking: any;
  serviceCart: any[] = [];
  groupedServiceCart: any[] = [];
  isMobile: boolean = false;

  /** Volume discount on the catering order: { applied, discount_amount, rule } */
  discount: any = null;
  /** Offers the customer can still unlock by adding guests (from vendor selection pricing). */
  upcomingOffers: any[] = [];

  constructor(
    private bookingService: BookingService,
    private apiService: ApiService,
    private router: Router,
    private location: Location
  ) { }

  /** Volume discount on the service order (bill-amount rules of its partner + Bhagona-wide). */
  serviceDiscount: any = null;
  /** Service offers the customer can still unlock by adding items. */
  serviceUpcoming: any[] = [];

  ngOnInit() {
    this.isMobile = window.innerWidth < 768;
    this.refreshCartData();
    this.loadPricing();
    this.loadServicePricing();
  }

  @HostListener('window:resize')
  onResize() {
    this.isMobile = window.innerWidth < 768;
  }

  refreshCartData() {
    this.eventBooking = this.bookingService.getEventBooking();
    this.serviceCart = this.bookingService.getServiceCart();
    this.groupCartItems();
  }

  private groupCartItems() {
    const groups: { [key: string]: any[] } = {};
    this.serviceCart.forEach(item => {
      // Fallback logic for missing parent_service_name
      const groupName = item?.parent_service_name || item?.category || 'Standalone Services';
      if (!groups[groupName]) {
        groups[groupName] = [];
      }
      groups[groupName].push(item);
    });

    this.groupedServiceCart = Object.keys(groups).map(key => ({
      serviceName: key,
      items: groups[key]
    }));
  }

  // ---- Catering details ----

  /** Chef order: the menu is priced at the primary chef's cooking rates. */
  get isChefOrder(): boolean {
    return this.eventBooking?.serviceType === 'chef' && (this.eventBooking?.selectedChefs || []).length > 0;
  }

  /** The partner the order is priced with: primary chef for chef orders, else the caterer. */
  get vendor(): any {
    if (this.isChefOrder) return this.eventBooking.selectedChefs[0];
    return this.eventBooking?.selectedVendor || null;
  }

  get alternateChefs(): any[] {
    return this.isChefOrder ? this.eventBooking.selectedChefs.slice(1) : [];
  }

  get partnerLabel(): string {
    return this.isChefOrder ? 'Primary chef' : 'Catering partner';
  }

  /** Partner page to return to after changing guests (offers re-price there). */
  get partnerPage(): string {
    return this.isChefOrder ? 'chef-selection' : 'vendor-selection';
  }

  get hasEventMenu(): boolean {
    return (this.eventBooking?.menuSelection || []).length > 0;
  }

  get guests(): number {
    return Math.max(Number(this.eventBooking?.totalMembers) || 0, 0);
  }

  get vegGuests(): number {
    return Number(this.eventBooking?.vegGuests) || 0;
  }

  get nonVegGuests(): number {
    return Number(this.eventBooking?.nonVegGuests) || 0;
  }

  /** Price of one plate: every selected dish once, at the chosen vendor's rates. */
  get pricePerPlate(): number {
    return (this.eventBooking?.menuSelection || []).reduce((sum: number, item: any) => sum + (Number(item.price) || 0), 0);
  }

  /** Food bill before discount: plate price x guests (matches what the payment page charges). */
  get eventTotal(): number {
    // Same rule for both flows: dish price x guests (a meal plan applies it to every meal of every day)
    return this.bookingService.getEventMenuTotal();
  }

  /** Multi-day plan from the event planner, if this booking has one. */
  get mealPlan(): any {
    return this.eventBooking?.mealPlan?.days?.length ? this.eventBooking.mealPlan : null;
  }

  get planRange(): string {
    const days = this.mealPlan?.days || [];
    if (!days.length) return '';
    const f = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
    return days.length === 1 ? f(days[0].date) : `${f(days[0].date)} – ${f(days[days.length - 1].date)}`;
  }

  /** "₹450 × 120" for one-day menus, "2,400 plates · 9 meals" for meal plans. */
  get breakdownLabel(): string {
    const plan = this.mealPlan;
    if (!plan) return `₹${this.pricePerPlate.toLocaleString('en-IN', { maximumFractionDigits: 2 })} × ${this.guests.toLocaleString('en-IN')} ${this.isChefOrder ? 'guests (cooking)' : 'plates'}`;
    let plates = 0, meals = 0;
    plan.days.forEach((d: any) => d.meals.forEach((m: any) => { meals++; plates += (Number(m.veg) || 0) + (Number(m.nonVeg) || 0); }));
    return `${plates.toLocaleString('en-IN')} plates · ${meals} meals`;
  }

  get discountAmount(): number {
    const amount = this.discount?.applied ? Number(this.discount.discount_amount) || 0 : 0;
    return Math.min(Math.max(amount, 0), this.eventTotal);
  }

  get discountLabel(): string {
    const r = this.discount?.rule;
    if (!r) return '';
    if (r.value && r.cond) return `${r.value} on ${r.cond}`; // already-shaped summary rule
    const n = Number(r.discount_value);
    const val = r.discount_type === 'free_plates' ? `${n} plate${n === 1 ? '' : 's'} free`
      : r.discount_type === 'percentage' ? `${n}% off` : `₹${n.toLocaleString('en-IN')} off`;
    const cond = r.rule_type === 'guest_count' ? `${r.min_value}+ guests` : `bill ₹${Number(r.min_value).toLocaleString('en-IN')}+`;
    return `${val} · ${cond}`;
  }

  /** Service items are priced by the chosen partner; until one is chosen there is no price yet. */
  get serviceTotal() {
    if (!this.servicePartner) return 0;
    return this.serviceCart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  }

  // ---- Service order ----

  get serviceOrder(): any {
    return this.bookingService.getServiceOrder();
  }

  /** Partner chosen for the service order (null until picked on the partners page). */
  get servicePartner(): any {
    return this.serviceOrder?.vendor || null;
  }

  get serviceName(): string {
    return (this.serviceOrder?.serviceName || this.serviceCart[0]?.parent_service_name || 'Services').trim();
  }

  get serviceIdForCart(): string {
    return this.bookingService.getServiceCartServiceId();
  }

  get serviceDiscountAmount(): number {
    const amount = this.serviceDiscount?.applied ? Number(this.serviceDiscount.discount_amount) || 0 : 0;
    return Math.min(Math.max(amount, 0), this.serviceTotal);
  }

  get serviceDiscountLabel(): string {
    const r = this.serviceDiscount?.rule;
    if (!r) return '';
    if (r.value && r.cond) return `${r.value} on ${r.cond}`;
    const n = Number(r.discount_value);
    const val = r.discount_type === 'percentage' ? `${n}% off` : `₹${n.toLocaleString('en-IN')} off`;
    return `${val} · bill ₹${Number(r.min_value).toLocaleString('en-IN')}+`;
  }

  /** Partner's quote from the partners page when the cart still matches it, else ask the server. */
  private loadServicePricing() {
    this.serviceDiscount = null;
    this.serviceUpcoming = [];
    if (!this.serviceCart.length || !this.servicePartner) return;
    const summary = this.servicePartner.summary;
    if (summary && Math.round(Number(summary.subtotal)) === Math.round(this.serviceTotal)) {
      this.serviceDiscount = summary;
      this.serviceUpcoming = summary.upcoming || [];
      return;
    }
    const total = this.serviceTotal;
    this.apiService.getApplicableDiscount(this.servicePartner.user_id, 0, total).subscribe({
      next: (res: any) => { if (Math.round(total) === Math.round(this.serviceTotal)) this.serviceDiscount = res?.status ? res.data : null; },
      error: () => this.serviceDiscount = null
    });
  }

  /** Back to the service's item page (add items / unlock an offer). */
  editServiceItems() {
    const id = this.serviceIdForCart || this.serviceOrder?.serviceId;
    if (id) this.router.navigate(['/service-details', id]);
  }

  /** Items picked but no partner yet: compare partners for this cart. */
  chooseServicePartner() {
    const id = this.serviceIdForCart || this.serviceOrder?.serviceId;
    if (id) this.router.navigate(['/vendor-selection'], { queryParams: { serviceId: id } });
  }

  /** Amount fees and GST are charged on: everything after the discounts (same as checkout/payment). */
  get taxableTotal() {
    return Math.max(this.serviceTotal + this.eventTotal - this.discountAmount - this.serviceDiscountAmount, 0);
  }

  /** Platform service fee, 5%. */
  get serviceFee() {
    return this.taxableTotal * 0.05;
  }

  /** GST, 18%. */
  get gst() {
    return this.taxableTotal * 0.18;
  }

  /** Figures for the header banner: shown for event bookings only. */
  get heroStats(): { value: string | number; label: string }[] {
    const out: { value: string | number; label: string }[] = [];
    if (!this.hasEventMenu) return out;
    const plan = this.mealPlan;
    if (plan) {
      out.push({ value: plan.days.length, label: 'Days' });
      out.push({ value: plan.days.reduce((a: number, d: any) => a + d.meals.length, 0), label: 'Meals' });
    }
    out.push({ value: (this.eventBooking.menuSelection || []).length, label: 'Dishes' });
    if (this.grandTotal > 0) out.push({ value: '₹' + Math.round(this.grandTotal).toLocaleString('en-IN'), label: 'Grand total' });
    return out;
  }

  get grandTotal() {
    return this.taxableTotal + this.serviceFee + this.gst;
  }

  /**
   * Use the pricing summary computed on vendor selection when it still matches this order;
   * otherwise ask the server for the discount on the current guest count and bill.
   */
  private loadPricing() {
    if (!this.hasEventMenu) return;
    const summary = this.vendor?.summary;
    if (summary && Number(summary.guests) === this.guests && Math.round(Number(summary.subtotal)) === Math.round(this.eventTotal)) {
      this.discount = summary;
      this.upcomingOffers = summary.upcoming || [];
      return;
    }
    this.apiService.getApplicableDiscount(this.vendor?.user_id || null, this.guests, this.eventTotal).subscribe({
      next: (res: any) => this.discount = res?.status ? res.data : null,
      error: () => this.discount = null
    });
  }

  /** Same as on vendor selection: change the guest count on the event page, then come back via partners. */
  addGuestsForOffer(guests: number) {
    const n = Math.floor(Number(guests) || 0);
    if (n <= 0 || !this.eventBooking?.eventId) return;
    this.router.navigate(['/event-details', this.eventBooking.eventId], {
      queryParams: { returnTo: this.partnerPage, addGuests: n }
    });
  }

  goBack() {
    this.location.back();
  }

  removeFromServiceCart(item: any) {
    this.bookingService.removeFromServiceCart(item);
    this.afterServiceCartChange();
  }

  addToServiceCart(item: any) {
    this.bookingService.addToServiceCart(item);
    this.afterServiceCartChange();
  }

  deleteFromServiceCart(item: any) {
    this.bookingService.deleteFromServiceCart(item);
    this.afterServiceCartChange();
  }

  /** Quantity changes keep the partner (same items); the discount is re-checked for the new total. */
  private afterServiceCartChange() {
    if (!this.bookingService.getServiceCart().length) this.bookingService.clearServiceCart();
    this.refreshCartData();
    this.loadServicePricing();
  }

  /** x on a dish in the meal plan. Removing a meal's last dish removes that meal (asks first). */
  removePlanDish(e: { date: string; slotId: number; slotName: string; itemId: number; lastInMeal: boolean }) {
    if (e.lastInMeal && !confirm(`This is the only dish in ${e.slotName}. Removing it removes ${e.slotName} from that day. Continue?`)) return;
    this.bookingService.removeMealPlanDish(e.date, e.slotId, e.itemId);
    this.refreshCartData();
    this.discount = null;
    this.upcomingOffers = [];
    this.loadPricing();
  }

  checkout() {
    this.router.navigate(['/checkout']);
  }
}
