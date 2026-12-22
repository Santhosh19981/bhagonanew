import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, forkJoin, of } from 'rxjs';
import { map, switchMap, tap } from 'rxjs/operators';
import { AuthService } from './auth.service';
import { config } from '../config';
import { MealPlan, mealGuests } from './meal-plan.model';

@Injectable({
  providedIn: 'root'
})
export class BookingService {
  private eventBooking = {
    eventName: '',
    eventDate: '',
    totalMembers: 0,
    vegGuests: 0,
    nonVegGuests: 0,
    menuSelection: [] as any[],
    serviceType: '' as 'chef' | 'catering' | 'service_booking' | '',
    selectedChefs: [] as any[],
    selectedVendor: null as any,
    eventId: '',
    serviceId: '',
    /** Multi-day plan from the event planner (null for the old single-day flow). */
    mealPlan: null as MealPlan | null
  };

  private serviceCart: any[] = [];
  /**
   * Service order (Kirana, Poultry, Tenthouse, ...): one service and one partner at a time,
   * kept apart from the catering vendor so both orders can sit in the cart together.
   * vendor = null until the customer picks a partner on the partners page.
   */
  private serviceOrder: { serviceId: string; serviceName: string; vendor: any; date?: string } | null = null;
  private readonly STORAGE_KEY = 'bhagona_cart_data';
  private cartCountSubject = new BehaviorSubject<number>(0);
  cartCount$ = this.cartCountSubject.asObservable();
  private readonly CUSTOMER_KEY = 'bhagona_customer_details';
  private apiUrl = config.apiUrl;
  private currentRatingOrderId: string | null = null;

  constructor(private http: HttpClient, private authService: AuthService) {
    this.loadFromLocalStorage();
    this.updateCartCount();
  }

  private saveToLocalStorage() {
    const data = {
      eventBooking: this.eventBooking,
      serviceCart: this.serviceCart,
      serviceOrder: this.serviceOrder
    };
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      // Storage quota exceeded (usually embedded base64 images) - retry without them
      try {
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data, (_key, value) =>
          typeof value === 'string' && value.startsWith('data:') && value.length > 2048 ? null : value
        ));
      } catch (err) {
        console.error('Unable to save cart to localStorage', err);
      }
    }
    this.updateCartCount();
  }

  private loadFromLocalStorage() {
    const stored = localStorage.getItem(this.STORAGE_KEY);
    if (stored) {
      try {
        const data = JSON.parse(stored);
        if (data.eventBooking) this.eventBooking = data.eventBooking;
        if (data.serviceCart) this.serviceCart = data.serviceCart;
        this.serviceOrder = data.serviceOrder || null;
      } catch (e) {
        console.error('Error loading cart from localStorage', e);
      }
    }
  }

  updateEventBooking(data: Partial<typeof this.eventBooking>) {
    this.eventBooking = { ...this.eventBooking, ...data };
    this.saveToLocalStorage();
  }

  getEventBooking() {
    return this.eventBooking;
  }

  updateServiceCart(items: any[]) {
    this.serviceCart = items;
    this.saveToLocalStorage();
  }

  addToServiceCart(item: any) {
    const itemId = item.service_item_id || item.id;
    const existing = this.serviceCart.find((i: any) => (i.service_item_id || i.id) === itemId);
    if (existing) {
      existing.quantity++;
    } else {
      this.serviceCart.push({ ...item, quantity: 1 });
    }
    this.saveToLocalStorage();
  }

  removeFromServiceCart(item: any) {
    const itemId = item.service_item_id || item.id;
    const index = this.serviceCart.findIndex((i: any) => (i.service_item_id || i.id) === itemId);
    if (index > -1) {
      if (this.serviceCart[index].quantity > 1) {
        this.serviceCart[index].quantity--;
      } else {
        this.serviceCart.splice(index, 1);
      }
    }
    this.saveToLocalStorage();
  }

  deleteFromServiceCart(item: any) {
    const itemId = item.service_item_id || item.id;
    const index = this.serviceCart.findIndex((i: any) => (i.service_item_id || i.id) === itemId);
    if (index > -1) {
      this.serviceCart.splice(index, 1);
    }
    this.saveToLocalStorage();
  }

  getServiceCart() {
    return this.serviceCart;
  }

  clearAll() {
    this.clearEventBooking();
    this.clearServiceCart();
  }

  clearEventBooking() {
    this.eventBooking = {
      eventName: '',
      eventDate: '',
      totalMembers: 0,
      vegGuests: 0,
      nonVegGuests: 0,
      menuSelection: [],
      serviceType: '',
      selectedChefs: [],
      selectedVendor: null,
      eventId: '',
      serviceId: '',
      mealPlan: null
    };
    this.saveToLocalStorage();
  }

  clearServiceCart() {
    this.serviceCart = [];
    this.serviceOrder = null;
    this.saveToLocalStorage();
  }

  // ---- Service orders ----

  getServiceOrder() {
    return this.serviceOrder;
  }

  /** Service the cart's items belong to ('' when the cart is empty). */
  getServiceCartServiceId(): string {
    const first = this.serviceCart[0];
    return first ? String(first.service_id ?? this.serviceOrder?.serviceId ?? '') : '';
  }

  /**
   * Starts / keeps a service order. Switching to another service empties the cart first
   * (one service and one partner per order, same as catering).
   */
  startServiceOrder(serviceId: string, serviceName: string) {
    const current = this.getServiceCartServiceId();
    if (current && current !== String(serviceId)) this.serviceCart = [];
    if (!this.serviceOrder || String(this.serviceOrder.serviceId) !== String(serviceId)) {
      this.serviceOrder = { serviceId: String(serviceId), serviceName, vendor: null };
    } else {
      this.serviceOrder.serviceName = serviceName || this.serviceOrder.serviceName;
    }
    this.saveToLocalStorage();
  }

  /**
   * Items changed after a partner was picked: prices go back to Bhagona prices and the
   * customer chooses (re-confirms) a partner again on the partners page.
   */
  resetServicePartner() {
    if (this.serviceOrder) this.serviceOrder.vendor = null;
    this.serviceCart = this.serviceCart.map(i => ({ ...i, price: i.base_price !== undefined ? Number(i.base_price) : Number(i.price) }));
    this.saveToLocalStorage();
  }

  /** Partner chosen: every item is re-priced at that partner's rates. */
  setServicePartner(vendor: any, prices: Map<number, number>) {
    if (!this.serviceOrder) return;
    this.serviceOrder.vendor = vendor;
    this.serviceCart = this.serviceCart.map(i => {
      const id = Number(i.service_item_id || i.id);
      const base = i.base_price !== undefined ? Number(i.base_price) : Number(i.price);
      return { ...i, base_price: base, price: prices.has(id) ? prices.get(id) : base };
    });
    this.saveToLocalStorage();
  }

  /** Delivery / service date for the service order (YYYY-MM-DD). */
  setServiceDate(date: string) {
    if (!this.serviceOrder) return;
    this.serviceOrder.date = date;
    this.saveToLocalStorage();
  }

  static todayStr(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** "id:qty,id:qty" for pricing the cart at each partner. */
  getServiceCartQuery(): string {
    return this.serviceCart
      .map(i => `${Number(i.service_item_id || i.id)}:${Math.max(Math.floor(Number(i.quantity) || 0), 0)}`)
      .filter(p => !p.endsWith(':0'))
      .join(',');
  }

  saveCustomerDetails(details: any) {
    localStorage.setItem(this.CUSTOMER_KEY, JSON.stringify(details));
  }

  getCustomerDetails() {
    const stored = localStorage.getItem(this.CUSTOMER_KEY);
    return stored ? JSON.parse(stored) : {
      name: '',
      mobile: '',
      email: '',
      address: ''
    };
  }

  placeOrder(orderType: 'event' | 'service', customerDetails: any, paymentMethod: string = 'Online'): Observable<any> {
    const user = this.authService.currentUserValue;
    if (!user) return of({ error: 'User not logged in' });

    const bookingData = {
      customer_user_id: user.id,
      event_id: orderType === 'event' ? (this.eventBooking.eventId || null) : null,
      service_id: orderType === 'service' ? (this.serviceOrder?.serviceId || this.getServiceCartServiceId() || null) : (this.eventBooking.serviceId || null),
      event_date: orderType === 'service'
        ? (this.serviceOrder?.date || BookingService.todayStr())
        : (this.eventBooking.eventDate || BookingService.todayStr()),
      total_members: orderType === 'event' ? (this.eventBooking.totalMembers || 0) : 0,
      veg_guests: orderType === 'event' ? (this.eventBooking.vegGuests || 0) : 0,
      non_veg_guests: orderType === 'event' ? (this.eventBooking.nonVegGuests || 0) : 0,
      booking_type: orderType === 'event' ? (this.eventBooking.serviceType === 'chef' ? 'chef_booking' : 'catering_booking') : 'service_booking',
      primary_chef_user_id: orderType === 'event' ? (this.eventBooking.selectedChefs[0]?.user_id || null) : null,
      alternate_chef1_user_id: orderType === 'event' ? (this.eventBooking.selectedChefs[1]?.user_id || null) : null,
      alternate_chef2_user_id: orderType === 'event' ? (this.eventBooking.selectedChefs[2]?.user_id || null) : null,
      primary_vendor_user_id: orderType === 'service'
        ? (this.serviceOrder?.vendor?.user_id || null)
        : (this.eventBooking.selectedVendor?.user_id || null),
      alternate_vendor1_user_id: null,
      alternate_vendor2_user_id: null,
      customer_name: customerDetails.name || '',
      customer_email: customerDetails.email || '',
      customer_mobile: customerDetails.mobile || '',
      customer_address: customerDetails.address || '',
      payment_method: paymentMethod
    };

    const plan = orderType === 'event' ? this.eventBooking.mealPlan : null;
    return this.http.post<any>(`${this.apiUrl}/bookings`, bookingData).pipe(
      switchMap(res => {
        const bookingId = res.booking_id;
        const orderId = res.order_id; // Capture alphanumeric ID
        if (plan?.days?.length) {
          // Multi-day plan: every day, meal and dish saved in one transaction
          const prices = this.menuPriceMap();
          const names = new Map<number, string>((this.eventBooking.menuSelection || []).map((m: any) => [Number(m.menu_item_id || m.id), m.name || m.item_name]));
          const days = plan.days.map(d => ({
            date: d.date,
            slots: d.meals.map(m => ({
              slot_id: m.slotId,
              slot_name: m.slotName,
              veg_guests: Number(m.veg) || 0,
              non_veg_guests: Number(m.nonVeg) || 0,
              items: m.itemIds.map(id => ({ menu_item_id: id, name: names.get(id) || null, price: prices.get(id) || 0 }))
            }))
          }));
          return this.http.post(`${this.apiUrl}/meal-plans/booking/${bookingId}`, { days }).pipe(
            map(() => ({ success: true, booking_id: bookingId, order_id: orderId }))
          );
        }
        const items = orderType === 'event' ? this.eventBooking.menuSelection : this.serviceCart;
        const itemRequests = items.map(item => {
          const isService = orderType === 'service';
          const itemId = item.menu_item_id || item.service_item_id || item.id || null;
          
          return this.http.post(`${this.apiUrl}/bookings/${bookingId}/menu-items`, {
            menu_item_id: isService ? null : itemId,
            service_item_id: isService ? itemId : null,
            quantity: item.quantity || 1,
            price: item.price || 0,
            item_name: item.name || item.item_name || item.service_name || null
          });
        });
        return forkJoin(itemRequests).pipe(map(() => ({ success: true, booking_id: bookingId, order_id: orderId })));
      }),
      // Clear only what was ordered: the other order (event or service) stays in the cart.
      tap(() => orderType === 'event' ? this.clearEventBooking() : this.clearServiceCart())
    );
  }

  // ---- Meal plan pricing (existing rule: dish price x guests, applied to every meal of every day) ----

  hasMealPlan(): boolean {
    return !!this.eventBooking.mealPlan?.days?.length;
  }

  /** Current price of each selected dish (re-priced when a caterer is chosen). */
  private menuPriceMap(): Map<number, number> {
    const map = new Map<number, number>();
    for (const item of this.eventBooking.menuSelection || []) {
      map.set(Number(item.menu_item_id || item.id), Number(item.price) || 0);
    }
    return map;
  }

  /** menu_item_id -> number of guests served that dish across all days and meals. */
  getMealPlanServings(): Map<number, number> {
    const out = new Map<number, number>();
    for (const day of this.eventBooking.mealPlan?.days || []) {
      for (const meal of day.meals) {
        for (const id of meal.itemIds) out.set(id, (out.get(id) || 0) + mealGuests(meal));
      }
    }
    return out;
  }

  /** Food subtotal for the event booking: works for both the meal plan and the old single-day menu. */
  getEventMenuTotal(): number {
    if (this.hasMealPlan()) {
      const prices = this.menuPriceMap();
      let total = 0;
      this.getMealPlanServings().forEach((qty, id) => { total += (prices.get(id) || 0) * qty; });
      return total;
    }
    const perPlate = (this.eventBooking.menuSelection || []).reduce((sum: number, item: any) => sum + (Number(item.price) || 0), 0);
    return perPlate * (Number(this.eventBooking.totalMembers) || 1);
  }

  /**
   * Removes one dish from one meal of the saved plan. A meal left with no dishes is dropped,
   * then an empty day; dishes no longer used anywhere leave menuSelection. Clears the plan when nothing is left.
   */
  removeMealPlanDish(date: string, slotId: number, itemId: number) {
    const plan = this.eventBooking.mealPlan;
    if (!plan) return;
    const days = plan.days
      .map(d => d.date !== date ? d : {
        ...d,
        meals: d.meals
          .map(m => m.slotId !== slotId ? m : { ...m, itemIds: m.itemIds.filter(id => id !== itemId) })
          .filter(m => m.itemIds.length > 0)
      })
      .filter(d => d.meals.length > 0);
    if (!days.length) {
      this.updateEventBooking({ mealPlan: null, menuSelection: [], eventDate: '', totalMembers: 0, vegGuests: 0, nonVegGuests: 0 });
      return;
    }
    const used = new Set(days.flatMap(d => d.meals.flatMap(m => m.itemIds)));
    const meals = days.flatMap(d => d.meals);
    this.updateEventBooking({
      mealPlan: { ...plan, days },
      menuSelection: (this.eventBooking.menuSelection || []).filter((i: any) => used.has(Number(i.menu_item_id || i.id))),
      eventDate: days[0].date,
      totalMembers: Math.max(...meals.map(m => mealGuests(m))),
      vegGuests: Math.max(...meals.map(m => Number(m.veg) || 0)),
      nonVegGuests: Math.max(...meals.map(m => Number(m.nonVeg) || 0)),
    });
  }

  /** Line items for payment / receipts: one per dish, quantity = servings. */
  getEventLineItems(): { name: string; price: number; quantity: number }[] {
    const menu = this.eventBooking.menuSelection || [];
    if (this.hasMealPlan()) {
      const servings = this.getMealPlanServings();
      return menu
        .filter((m: any) => servings.has(Number(m.menu_item_id || m.id)))
        .map((m: any) => ({ name: m.item_name || m.name, price: Number(m.price) || 0, quantity: servings.get(Number(m.menu_item_id || m.id)) || 0 }));
    }
    return menu.map((m: any) => ({ name: m.item_name || m.name, price: Number(m.price) || 0, quantity: Number(this.eventBooking.totalMembers) || 0 }));
  }

  getTotalAmount(): number {
    const menuTotal = this.getEventMenuTotal();
    const serviceTotal = (this.serviceCart || []).reduce((sum, item) => sum + (item.price * item.quantity), 0);
    return menuTotal + serviceTotal;
  }

  getOrders(): Observable<any[]> {
    const user = this.authService.currentUserValue;
    if (!user) return of([]);
    return this.http.get<any>(`${this.apiUrl}/orders/customer/${user.id}`).pipe(
      map(res => res.data || [])
    );
  }

  getOrderDetail(bookingId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/bookings/${bookingId}`);
  }

  updateOrderStatus(orderId: string | number, status: string): Observable<any> {
    return this.http.patch(`${this.apiUrl}/orders/${orderId}/status`, { booking_status: status });
  }

  // --- PARTNER METHODS ---
  getPartnerOrders(userId: string | number, role: string): Observable<any[]> {
    return this.http.get<any>(`${this.apiUrl}/bookings/partner/${userId}?role=${role}`).pipe(
      map(res => res.data || [])
    );
  }

  respondToBooking(bookingId: number, userId: string | number, role: string, status: 'accepted' | 'rejected', comments: string = ''): Observable<any> {
    return this.http.post(`${this.apiUrl}/bookings/respond`, {
      booking_id: bookingId,
      user_id: userId,
      role: role,
      acceptance_status: status,
      comments: comments
    });
  }

  getCartCount(): number {
    return this.calculateCurrentCount();
  }

  private updateCartCount() {
    const count = this.calculateCurrentCount();
    this.cartCountSubject.next(count);
  }

  private calculateCurrentCount(): number {
    const menuCount = (this.eventBooking.menuSelection || []).length;
    const serviceCount = (this.serviceCart || []).reduce((sum: number, item: any) => sum + (Number(item.quantity) || 1), 0);
    return menuCount + serviceCount;
  }

  getCurrentRatingOrder(): string | null {
    return this.currentRatingOrderId;
  }

  setCurrentRatingOrder(id: string | null) {
    this.currentRatingOrderId = id;
  }

  updateOrderRating(bookingId: any, ratingData: any): Observable<any> {
    const user = this.authService.currentUserValue;
    if (!user) return of({ error: 'User not logged in' });

    const reviewPayload = {
      booking_id: bookingId,
      customer_user_id: user.id,
      hygiene: ratingData.hygiene,
      food_taste: ratingData.taste,
      chef_behavior: ratingData.behavior || 0,
      comments: ratingData.comment
    };

    return this.http.post(`${this.apiUrl}/reviews`, reviewPayload);
  }
}
