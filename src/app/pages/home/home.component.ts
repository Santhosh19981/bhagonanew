import { AfterViewInit, Component, OnInit, OnDestroy } from '@angular/core';
import Swiper from 'swiper';
import { Autoplay, Navigation, Pagination } from 'swiper/modules';
import { ApiService } from '../../services/api.service';
import { ResponsiveService } from '../../services/responsive.service';
import { BookingService } from '../../services/booking.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent implements AfterViewInit, OnInit, OnDestroy {
  events: any[] = [];
  services: any[] = [];
  chefs: any[] = [];
  
  isMobile: boolean = false;
  showOnboarding: boolean = false;
  onboardingStep: number = 0;
  cartCount: number = 0;
  isLoading: boolean = true;
  private loadingStates = { events: true, services: true, chefs: true, hero: true };

  /** Hero slider banners from the admin panel. Empty = show the built-in slides. */
  heroBanners: any[] = [];
  heroLoaded = false;
  
  showLocationModal: boolean = false;
  loadingLocation: boolean = false;
  locationSearchQuery: string = '';
  selectedLocation: string = 'Delhi, India';
  popularCities: string[] = ['Delhi', 'Mumbai', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata', 'Pune', 'Noida'];
  
  heroSwiper: any;
  eventsSwiper: any;
  servicesSwiper: any;
  
  private sub = new Subscription();

  constructor(
    private apiService: ApiService,
    private responsiveService: ResponsiveService,
    private bookingService: BookingService
  ) { }

  ngOnInit() {
    this.selectedLocation = localStorage.getItem('selectedLocation') || 'Delhi, India';
    this.sub.add(
      this.responsiveService.isMobile$.subscribe(val => {
        this.isMobile = val;
        if (this.isMobile) {
          const onboarded = localStorage.getItem('bhagona_onboarded');
          this.showOnboarding = onboarded !== 'true';
        }
      })
    );
    this.sub.add(
      this.bookingService.cartCount$.subscribe((count: number) => {
        this.cartCount = count;
      })
    );

    this.fetchHeroBanners();
    this.fetchEvents();
    this.fetchServices();
    this.fetchChefs();
  }

  checkLoading() {
    if (!this.loadingStates.events && !this.loadingStates.services && !this.loadingStates.chefs && !this.loadingStates.hero) {
      this.isLoading = false;
      // Slides are rendered only now, so (re)build the slider on the final DOM.
      setTimeout(() => this.initHeroSwiper(), 100);
    }
  }

  ngOnDestroy() {
    this.sub.unsubscribe();
    if (this.heroSwiper) {
      this.heroSwiper.destroy(true, true);
    }
    if (this.eventsSwiper) {
      this.eventsSwiper.destroy(true, true);
    }
    if (this.servicesSwiper) {
      this.servicesSwiper.destroy(true, true);
    }
  }

  nextOnboarding() {
    if (this.onboardingStep < 2) {
      this.onboardingStep++;
    } else {
      this.completeOnboarding();
    }
  }

  skipOnboarding() {
    this.completeOnboarding();
  }

  completeOnboarding() {
    localStorage.setItem('bhagona_onboarded', 'true');
    this.showOnboarding = false;
  }

  openLocationModal() {
    this.showLocationModal = true;
    this.locationSearchQuery = '';
  }

  closeLocationModal() {
    this.showLocationModal = false;
  }

  selectCity(city: string) {
    this.selectedLocation = `${city}, India`;
    localStorage.setItem('selectedLocation', this.selectedLocation);
    this.closeLocationModal();
  }

  selectManualLocation() {
    if (this.locationSearchQuery && this.locationSearchQuery.trim()) {
      this.selectedLocation = this.locationSearchQuery.trim();
      localStorage.setItem('selectedLocation', this.selectedLocation);
      this.closeLocationModal();
    }
  }

  getCurrentLocation() {
    this.loadingLocation = true;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
          
          fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=10`, {
            headers: {
              'Accept-Language': 'en'
            }
          })
            .then(res => res.json())
            .then(data => {
              if (data && data.address) {
                const city = data.address.city || data.address.town || data.address.suburb || data.address.village || data.address.state || 'Detected Location';
                const country = data.address.country || 'India';
                this.selectedLocation = `${city}, ${country}`;
              } else {
                this.selectedLocation = `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E`;
              }
              localStorage.setItem('selectedLocation', this.selectedLocation);
              this.closeLocationModal();
              this.loadingLocation = false;
            })
            .catch(err => {
              console.error('Nominatim reverse geocoding failed, falling back to coordinates:', err);
              this.selectedLocation = `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E`;
              localStorage.setItem('selectedLocation', this.selectedLocation);
              this.closeLocationModal();
              this.loadingLocation = false;
            });
        },
        (error) => {
          console.warn('Geolocation permission denied or error, trying IP fallback:', error);
          this.getIPLocation();
        },
        { timeout: 8000 }
      );
    } else {
      this.getIPLocation();
    }
  }

  getIPLocation() {
    fetch('https://ipapi.co/json/')
      .then(res => res.json())
      .then(data => {
        if (data && data.city) {
          const city = data.city;
          const country = data.country_name || 'India';
          this.selectedLocation = `${city}, ${country}`;
        } else {
          this.selectedLocation = 'Delhi, India';
        }
        localStorage.setItem('selectedLocation', this.selectedLocation);
        this.closeLocationModal();
        this.loadingLocation = false;
      })
      .catch(err => {
        console.error('IP Geolocation failed:', err);
        this.selectedLocation = 'Delhi, India';
        this.closeLocationModal();
        this.loadingLocation = false;
      });
  }

  getShortName(name: string): string {
    const n = (name || '').trim();
    if (n.toLowerCase().includes('function')) return 'Function halls';
    if (n.toLowerCase().includes('kirana')) return 'Kirana';
    if (n.toLowerCase().includes('poultry')) return 'Poultry';
    if (n.toLowerCase().includes('vegetable')) return 'Vegetables';
    if (n.toLowerCase().includes('tent')) return 'Tenthouse';
    if (n.toLowerCase().includes('dairy')) return 'Dairy';
    if (n.toLowerCase().includes('beverage')) return 'Beverage';
    return n.split(' ')[0];
  }

  getServiceIcon(name: string): string {
    const n = (name || '').toLowerCase();
    if (n.includes('hall') || n.includes('venue')) return 'bi-building';
    if (n.includes('kirana') || n.includes('grocery')) return 'bi-cart3';
    if (n.includes('poultry') || n.includes('mutton') || n.includes('meat')) return 'bi-droplet';
    if (n.includes('veg') && !n.includes('beverage')) return 'bi-circle';
    if (n.includes('tent') || n.includes('vessel') || n.includes('decor')) return 'bi-house-door';
    if (n.includes('dairy') || n.includes('milk')) return 'bi-cup-hot';
    if (n.includes('beverage') || n.includes('drink') || n.includes('refresh')) return 'bi-glass-wine';
    if (n.includes('dessert') || n.includes('sweet')) return 'bi-cake2';
    if (n.includes('photo') || n.includes('camera')) return 'bi-camera';
    if (n.includes('music') || n.includes('band')) return 'bi-music-note-beamed';
    if (n.includes('paint') || n.includes('entertain') || n.includes('joker') || n.includes('game')) return 'bi-emoji-smile';
    if (n.includes('trans') || n.includes('truck') || n.includes('delivery')) return 'bi-truck';
    return 'bi-award';
  }

  initEventsSwiper() {
    setTimeout(() => {
      if (this.eventsSwiper) {
        this.eventsSwiper.destroy(true, true);
      }
      this.eventsSwiper = new Swiper('.swiper-events', {
        modules: [Pagination],
        slidesPerView: 'auto',
        spaceBetween: 16,
        pagination: { el: '.swiper-pagination-events', clickable: true },
      });
    }, 100);
  }

  initServicesSwiper() {
    setTimeout(() => {
      if (this.servicesSwiper) {
        this.servicesSwiper.destroy(true, true);
      }
      this.servicesSwiper = new Swiper('.swiper-services', {
        modules: [Pagination],
        slidesPerView: 'auto',
        spaceBetween: 16,
        pagination: { el: '.swiper-pagination-services', clickable: true },
      });
    }, 100);
  }

  fetchHeroBanners() {
    this.apiService.getHeroBanners().subscribe({
      next: (res: any) => {
        this.heroBanners = res?.status && Array.isArray(res.data) ? res.data : [];
        this.heroLoaded = true;
        this.loadingStates.hero = false;
        this.checkLoading();
      },
      error: (err) => {
        console.error('Error fetching hero banners:', err);
        this.heroBanners = [];
        this.heroLoaded = true;
        this.loadingStates.hero = false;
        this.checkLoading();
      }
    });
  }

  heroImage(path: string | null, fallback?: string | null): string {
    return this.apiService.getImageUrl(path) || this.apiService.getImageUrl(fallback || null) || '';
  }

  private static readonly HERO_POSITIONS: Record<string, string> = {
    center: 'center', top: 'center top', '15': 'center 15%', '20': 'center 20%', '30': 'center 30%', bottom: 'center bottom'
  };
  heroPosition(b: any): string {
    return HomeComponent.HERO_POSITIONS[b?.image_position] || 'center';
  }

  private static readonly HERO_ACCENTS: Record<string, { border: string; text: string; dot: string; glow: string }> = {
    amber: { border: 'rgba(251,191,36,.4)', text: '#fcd34d', dot: '#e87f2c', glow: 'rgba(245,158,11,.2)' },
    orange: { border: 'rgba(251,146,60,.4)', text: '#fdba74', dot: '#f59e0b', glow: 'rgba(234,88,12,.2)' },
    rose: { border: 'rgba(251,113,133,.4)', text: '#fda4af', dot: '#f43f5e', glow: 'rgba(244,63,94,.2)' },
    emerald: { border: 'rgba(52,211,153,.4)', text: '#6ee7b7', dot: '#10b981', glow: 'rgba(16,185,129,.2)' },
    cyan: { border: 'rgba(34,211,238,.4)', text: '#67e8f9', dot: '#06b6d4', glow: 'rgba(99,102,241,.2)' },
    violet: { border: 'rgba(167,139,250,.4)', text: '#c4b5fd', dot: '#8b5cf6', glow: 'rgba(139,92,246,.2)' }
  };
  heroAccent(b: any) {
    return HomeComponent.HERO_ACCENTS[b?.accent] || HomeComponent.HERO_ACCENTS['amber'];
  }
  heroGlow(b: any): string {
    return `linear-gradient(to bottom right, ${this.heroAccent(b).glow}, rgba(245,158,11,.1), transparent)`;
  }

  /** True when the slide shows any text or buttons; image-only banners get no dark overlay. */
  heroHasContent(b: any): boolean {
    const s = (v: any) => String(v || '').trim();
    return !!(s(b?.badge_text) || s(b?.title) || s(b?.highlight_text) || s(b?.description)
      || s(b?.primary_cta_text) || s(b?.secondary_cta_text)
      || (b?.features || []).some((f: any) => s(f?.text)));
  }

  isExternalLink(link: string | null | undefined): boolean {
    return /^https?:\/\//i.test(String(link || ''));
  }

  trackHero(_i: number, b: any) {
    return b.id;
  }

  fetchChefs() {
    this.apiService.getChefs().subscribe({
      next: (res: any) => {
        if (res.status) {
          this.chefs = (res.data || []).map((c: any) => ({
            ...c,
            image: this.apiService.getImageUrl(c.display_url || c.image)
          })).slice(0, 4); // Limit to top 4 popular chefs
        }
        this.loadingStates.chefs = false;
        this.checkLoading();
      },
      error: (err) => {
        console.error('Error fetching chefs:', err);
        this.loadingStates.chefs = false;
        this.checkLoading();
      }
    });
  }

  fetchEvents() {
    this.apiService.getEvents().subscribe({
      next: (res: any) => {
        if (res.status) {
          this.events = (res.data || []).map((e: any) => ({
            ...e,
            image_url: this.apiService.getImageUrl(e.display_url || e.image_url)
          })).sort((a: any, b: any) => a.event_id - b.event_id);
          this.initEventsSwiper();
        }
        this.loadingStates.events = false;
        this.checkLoading();
      },
      error: (err) => {
        console.error('Error fetching events:', err);
        this.loadingStates.events = false;
        this.checkLoading();
      }
    });
  }

  fetchServices() {
    this.apiService.getServices().subscribe({
      next: (res: any) => {
        if (res.status) {
          this.services = (res.data || []).map((s: any) => ({
            ...s,
            image_data: this.apiService.getImageUrl(s.display_url || s.image_data)
          })).sort((a: any, b: any) => a.service_id - b.service_id);
          this.initServicesSwiper();
        }
        this.loadingStates.services = false;
        this.checkLoading();
      },
      error: (err) => {
        console.error('Error fetching services:', err);
        this.loadingStates.services = false;
        this.checkLoading();
      }
    });
  }

  initHeroSwiper() {
    if (this.isMobile) return;
    if (this.heroSwiper) {
      this.heroSwiper.destroy(true, true);
      this.heroSwiper = null;
    }

    const swiperEl = document.querySelector('.main-hero-swiper');
    if (!swiperEl) return;

    const slideCount = swiperEl.querySelectorAll('.swiper-wrapper > .swiper-slide').length;
    this.heroSwiper = new Swiper('.main-hero-swiper', {
      modules: [Pagination, Autoplay],
      loop: slideCount > 1,
      autoplay: {
        delay: 3800,
        disableOnInteraction: false,
        pauseOnMouseEnter: false,
        waitForTransition: true,
      },
      speed: 1200,
      grabCursor: true,
      pagination: {
        el: '.main-hero-swiper .swiper-pagination',
        clickable: true
      },
    });
  }

  ngAfterViewInit() {
    if (!this.isMobile) {
      setTimeout(() => {
        this.initHeroSwiper();
      }, 150);
    }
  }
}
