import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { Location } from '@angular/common';
import { Subscription } from 'rxjs';
import { BookingService } from '../../services/booking.service';
import { ApiService } from '../../services/api.service';
import { ResponsiveService } from '../../services/responsive.service';

/**
 * Service order, step 1: pick items (same workflow as the catering menu).
 * The customer chooses items and quantities from the Bhagona catalog for one service.
 * Next step (vendor-selection?serviceId=) prices that cart at every partner with their offers.
 */
@Component({
  selector: 'app-service-details',
  templateUrl: './service-details.component.html',
  styleUrl: './service-details.component.scss'
})
export class ServiceDetailsComponent implements OnInit, OnDestroy {
  serviceId = '';
  selectedService: any = null;
  items: any[] = [];
  cart: any[] = [];
  isLoading = true;
  loadError = false;
  isMobile = false;
  search = '';
  /** Item waiting for "replace your cart?" confirmation (cart holds another service). */
  pendingItem: any = null;
  partnerResetNotice = false;
  readonly today = BookingService.todayStr();
  private sub = new Subscription();

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private bookingService: BookingService,
    private apiService: ApiService,
    private location: Location,
    private responsiveService: ResponsiveService
  ) { }

  ngOnInit() {
    this.sub.add(this.responsiveService.isMobile$.subscribe(m => this.isMobile = m));
    this.sub.add(this.route.params.subscribe((params: any) => {
      this.serviceId = String(params['id'] || '');
      this.cart = this.bookingService.getServiceCart();
      if (this.serviceId) this.fetchService();
      else this.router.navigate(['/services']);
    }));
  }

  ngOnDestroy() {
    this.sub.unsubscribe();
  }

  // ── Data ─────────────────────────────────────────────────────────────────
  fetchService() {
    this.isLoading = true;
    this.loadError = false;
    // Always the full Bhagona catalog: partners are compared on the next step.
    this.apiService.getServiceItemsById(this.serviceId).subscribe({
      next: (res: any) => {
        this.isLoading = false;
        if (res?.status !== 'success' || !res.data) { this.loadError = true; return; }
        // Catering is booked through the event menu, not a list of items.
        if (/cater/i.test(res.data.name || '')) { this.router.navigate(['/vendor-selection'], { replaceUrl: true }); return; }
        this.selectedService = {
          ...res.data,
          image_data: this.apiService.getImageUrl(res.data.display_url || res.data.image_data)
        };
        this.items = (res.data.items || []).map((item: any) => ({
          ...item,
          service_id: Number(item.service_id || this.serviceId),
          base_price: Number(item.base_price ?? item.price) || 0,
          price: Number(item.base_price ?? item.price) || 0,
          unit: (item.quantity_type || '').trim(),
          image: this.apiService.getImageUrl(item.display_url || item.image || item.image_url)
        }));
      },
      error: (err) => {
        console.error('Error fetching service details:', err);
        this.isLoading = false;
        this.loadError = true;
      }
    });
  }

  get serviceName(): string {
    return (this.selectedService?.name || 'Service').trim();
  }

  get filteredItems(): any[] {
    const q = this.search.toLowerCase().trim();
    return q ? this.items.filter(i => (i.name || '').toLowerCase().includes(q) || (i.description || '').toLowerCase().includes(q)) : this.items;
  }

  // ── Cart (this service only) ─────────────────────────────────────────────
  /** True when the cart already holds items of another service. */
  private get cartHasOtherService(): boolean {
    const current = this.bookingService.getServiceCartServiceId();
    return !!current && current !== this.serviceId;
  }

  get otherServiceName(): string {
    return this.bookingService.getServiceOrder()?.serviceName || this.cart[0]?.parent_service_name || 'another service';
  }

  private idOf(item: any): number {
    return Number(item.service_item_id || item.id);
  }

  getQuantity(item: any): number {
    if (this.cartHasOtherService) return 0;
    return this.cart.find(i => this.idOf(i) === this.idOf(item))?.quantity || 0;
  }

  addToCart(item: any) {
    if (this.cartHasOtherService) { this.pendingItem = item; return; }
    this.changeQty(item, 1);
  }

  removeFromCart(item: any) {
    this.changeQty(item, -1);
  }

  /** Typed quantity (bulk items like rice, chicken in kg). */
  setQuantity(item: any, value: any) {
    const n = Math.min(Math.max(Math.floor(Number(value) || 0), 0), 10000);
    this.changeQty(item, n - this.getQuantity(item));
  }

  private changeQty(item: any, delta: number) {
    if (!delta) return;
    this.bookingService.startServiceOrder(this.serviceId, this.serviceName);
    const cart = this.bookingService.getServiceCart().map(i => ({ ...i }));
    const idx = cart.findIndex(i => this.idOf(i) === this.idOf(item));
    let newItem = false;
    if (idx > -1) {
      cart[idx].quantity = Math.max((Number(cart[idx].quantity) || 0) + delta, 0);
      if (!cart[idx].quantity) cart.splice(idx, 1);
    } else if (delta > 0) {
      cart.push({ ...item, quantity: delta, parent_service_name: this.serviceName });
      newItem = true;
    }
    this.bookingService.updateServiceCart(cart);
    // Quantity changes keep the partner's prices; a new item needs a fresh partner quote
    // (the chosen partner may not offer it).
    if (newItem && this.bookingService.getServiceOrder()?.vendor) {
      this.bookingService.resetServicePartner();
      this.partnerResetNotice = true;
    }
    if (!cart.length) this.bookingService.clearServiceCart();
    this.cart = this.bookingService.getServiceCart();
  }

  confirmReplaceCart() {
    const item = this.pendingItem;
    this.pendingItem = null;
    this.bookingService.clearServiceCart();
    this.cart = [];
    if (item) this.changeQty(item, 1);
  }

  cancelReplaceCart() {
    this.pendingItem = null;
  }

  get currentCart(): any[] {
    return this.cartHasOtherService ? [] : this.cart;
  }

  get totalItems(): number {
    return this.currentCart.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
  }

  /** Estimate at Bhagona prices; the partner's own prices are shown on the next step. */
  get estimate(): number {
    return this.currentCart.reduce((sum, i) => sum + (Number(i.base_price ?? i.price) || 0) * (Number(i.quantity) || 0), 0);
  }

  get partner(): any {
    const order = this.bookingService.getServiceOrder();
    return order && String(order.serviceId) === this.serviceId ? order.vendor : null;
  }

  get serviceDate(): string {
    return this.bookingService.getServiceOrder()?.date || '';
  }

  onDateChange(value: string) {
    if (!this.currentCart.length) this.bookingService.startServiceOrder(this.serviceId, this.serviceName);
    this.bookingService.setServiceDate(value && value >= this.today ? value : this.today);
  }

  // ── Navigation ───────────────────────────────────────────────────────────
  goBack() {
    this.location.back();
  }

  /** Step 2: compare partners priced for this cart. */
  proceed() {
    if (!this.currentCart.length) return;
    if (this.partner) { this.router.navigate(['/cart']); return; }
    this.router.navigate(['/vendor-selection'], { queryParams: { serviceId: this.serviceId } });
  }

  comparePartners() {
    if (!this.currentCart.length) return;
    this.router.navigate(['/vendor-selection'], { queryParams: { serviceId: this.serviceId } });
  }
}
