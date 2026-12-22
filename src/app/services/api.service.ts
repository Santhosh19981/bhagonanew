import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, throwError, timer } from 'rxjs';
import { catchError, retry, shareReplay, tap, timeout } from 'rxjs/operators';
import { config } from '../config';

@Injectable({
    providedIn: 'root'
})
export class ApiService {
    get baseUrl(): string {
        return config.apiUrl;
    }

    constructor(private http: HttpClient) { }

    // ------------------------------------------------------------------
    // Catalog cache: menu / events / services rarely change, so we keep
    //  - an in-memory copy (instant navigation inside the app), and
    //  - a persisted copy in localStorage (instant first paint on reload,
    //    and a fallback when the network is slow or fails).
    // Every call still revalidates from the server after the TTL.
    // ------------------------------------------------------------------
    private static readonly CACHE_PREFIX = 'bhagona_api_cache_v1:';
    private static readonly CACHE_TTL_MS = 2 * 60 * 1000;
    private static readonly MAX_PERSIST_CHARS = 1_000_000;
    private memCache = new Map<string, { at: number; obs: Observable<any> }>();

    /** Synchronously returns the last saved response for a catalog path (or null). */
    getCachedSnapshot(path: string): any {
        try {
            const raw = localStorage.getItem(ApiService.CACHE_PREFIX + this.baseUrl + path);
            return raw ? JSON.parse(raw).data : null;
        } catch {
            return null;
        }
    }

    private persist(url: string, data: any) {
        try {
            const raw = JSON.stringify({ at: Date.now(), data });
            if (raw.length > ApiService.MAX_PERSIST_CHARS) return; // never fill storage with huge payloads
            localStorage.setItem(ApiService.CACHE_PREFIX + url, raw);
        } catch {
            // storage full / disabled - caching is best effort
        }
    }

    private cachedGet(path: string): Observable<any> {
        const url = `${this.baseUrl}${path}`;
        const hit = this.memCache.get(url);
        if (hit && Date.now() - hit.at < ApiService.CACHE_TTL_MS) {
            return hit.obs;
        }

        const obs = this.http.get(url).pipe(
            timeout(20000),
            retry({ count: 2, delay: (_err, attempt) => timer(attempt * 1000) }),
            tap(res => this.persist(url, res)),
            catchError(err => {
                this.memCache.delete(url);
                const stale = this.getCachedSnapshot(path);
                return stale ? of(stale) : throwError(() => err);
            }),
            shareReplay(1)
        );
        this.memCache.set(url, { at: Date.now(), obs });
        return obs;
    }

    getImageUrl(path: string | null): string | null {
        if (typeof path !== 'string') return null;
        path = path.trim();
        // Ignore junk values ("", "undefined", "null") so callers fall back to a default image
        if (!path || path === 'undefined' || path === 'null' || path === 'NaN') return null;
        if (path.startsWith('data:')) return path;
        
        // Fix for hardcoded localhost URLs in database
        if (path.includes('localhost:3000')) {
            return path.replace('http://localhost:3000', this.baseUrl);
        }

        if (path.startsWith('/')) {
            return `${this.baseUrl}${path}`;
        }
        return path;
    }

    getEvents(): Observable<any> {
        return this.cachedGet('/customer/events');
    }

    getEventById(id: any): Observable<any> {
        return this.http.get(`${this.baseUrl}/customer/events/${id}`);
    }

    getServices(): Observable<any> {
        return this.cachedGet('/customer/services');
    }

    getMenuCategories(): Observable<any> {
        return this.cachedGet('/menu-categories');
    }

    getMenuSubcategories(): Observable<any> {
        return this.cachedGet('/menu-subcategories');
    }

    getMenuItems(): Observable<any> {
        return this.cachedGet('/menu-items');
    }

    /**
     * Approved chefs. With menuItemIds (chef flow after menu selection) each chef also gets
     * `menu_pricing` (cooking price per person for that menu) and, with a guest count,
     * `pricing_summary` (total, discount, upcoming offers): same shape as catering vendors.
     */
    getChefs(menuItemIds: number[] = [], guestCount: number = 0, servings: Map<number, number> | null = null): Observable<any> {
        const params: any = {};
        if (menuItemIds.length) params.menu_item_ids = menuItemIds.join(',');
        if (menuItemIds.length && guestCount > 0) params.guest_count = guestCount;
        if (menuItemIds.length && servings && servings.size) {
            params.servings = [...servings.entries()].map(([id, qty]) => `${id}:${qty}`).join(',');
        }
        return this.http.get(`${this.baseUrl}/customer/partners/chefs`, { params });
    }
    getServiceItemsById(id: any, vendorId?: any): Observable<any> {
        const params: any = {};
        if (vendorId) {
            params.vendor_id = vendorId;
        }
        // One quiet retry: a dropped DB connection on the server should not show the customer an error.
        return this.http.get(`${this.baseUrl}/customer/service-items/${id}`, { params }).pipe(retry({ count: 1, delay: 500 }));
    }

    /** Vendors for a service. With menuItemIds (catering), each vendor also gets `menu_pricing` for that menu. */
    getVendorsByServiceId(serviceId: string, menuItemIds: number[] = [], guestCount: number = 0, servings: Map<number, number> | null = null, serviceItems: string = ''): Observable<any> {
        const params: any = { service_id: serviceId };
        // Service flow: items=id:qty,... -> each vendor gets `item_pricing` + `pricing_summary` for that cart
        if (serviceItems) params.items = serviceItems;
        if (menuItemIds.length) params.menu_item_ids = menuItemIds.join(',');
        // With a guest count each vendor also gets `pricing_summary` (total, discount, upcoming offers)
        if (menuItemIds.length && guestCount > 0) params.guest_count = guestCount;
        // Multi-day meal plan: price every dish by how many guests it serves across all days and meals
        if (menuItemIds.length && servings && servings.size) {
            params.servings = [...servings.entries()].map(([id, qty]) => `${id}:${qty}`).join(',');
        }
        return this.http.get(`${this.baseUrl}/customer/partners/vendors`, { params });
    }

    // ---- Multi-day meal plans ----

    /** Meal slots, combos and dish groups configured by the admin. */
    getMealPlanCatalog(): Observable<any> {
        return this.http.get(`${this.baseUrl}/meal-plans/catalog`).pipe(
            timeout(20000),
            retry({ count: 2, delay: (_err, attempt) => timer(attempt * 1000) })
        );
    }

    /** Saves the whole day-by-day plan for a booking in one request. */
    saveBookingMealPlan(bookingId: number, days: any[]): Observable<any> {
        return this.http.post(`${this.baseUrl}/meal-plans/booking/${bookingId}`, { days });
    }

    getBookingMealPlan(bookingId: number): Observable<any> {
        return this.http.get(`${this.baseUrl}/meal-plans/booking/${bookingId}`);
    }

    /** Home page hero slider banners (managed by admin in Hero Banners), active ones in display order. */
    getHeroBanners(): Observable<any> {
        return this.http.get(`${this.baseUrl}/hero-banners`);
    }

    getBanners(vendorId?: any, serviceId?: any): Observable<any> {
        let url = `${this.baseUrl}/banners`;
        const params: any = {};
        if (vendorId) params.vendor_id = vendorId;
        if (serviceId) params.service_id = serviceId;
        return this.http.get(url, { params });
    }

    getOffers(vendorId: any, serviceId?: any): Observable<any> {
        if (!vendorId || vendorId === 'undefined') {
            return new Observable(observer => {
                observer.next({ status: true, data: [] });
                observer.complete();
            });
        }
        let url = `${this.baseUrl}/offers/active/${vendorId}`;
        const params: any = {};
        if (serviceId) params.service_id = serviceId;
        return this.http.get(url, { params });
    }

    getReviews(vendorId: any): Observable<any> {
        if (!vendorId || vendorId === 'undefined') {
            return new Observable(observer => {
                observer.next({ status: true, data: [] });
                observer.complete();
            });
        }
        return this.http.get(`${this.baseUrl}/reviews/vendor/${vendorId}`);
    }

    /** Best volume discount (guest count / bill amount) for an order. Not cached: depends on the cart. */
    getApplicableDiscount(vendorId: any, guestCount: number, billAmount: number): Observable<any> {
        const params: any = { guest_count: guestCount || 0, bill_amount: billAmount || 0 };
        if (vendorId) params.vendor_id = vendorId;
        return this.http.get(`${this.baseUrl}/discounts/applicable`, { params });
    }

    /** Records the discount on a booking; the server recomputes it and returns the final amount. */
    applyDiscountToBooking(data: { booking_id: number; vendor_id: any; guest_count: number; bill_amount: number }): Observable<any> {
        return this.http.post(`${this.baseUrl}/discounts/apply`, data);
    }

    createRazorpayOrder(data: any): Observable<any> {
        return this.http.post(`${this.baseUrl}/razorpay/create-order`, data);
    }

    verifyRazorpayPayment(data: any): Observable<any> {
        return this.http.post(`${this.baseUrl}/razorpay/verify-payment`, data);
    }
}

