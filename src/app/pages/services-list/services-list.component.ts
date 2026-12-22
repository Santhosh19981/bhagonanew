import { Component, OnInit } from '@angular/core';
import { Location } from '@angular/common';
import { ApiService } from '../../services/api.service';

@Component({
    selector: 'app-services-list',
    templateUrl: './services-list.component.html',
    styleUrl: './services-list.component.scss'
})
export class ServicesListComponent implements OnInit {
    services: any[] = [];
    isLoading: boolean = true;
    loadError = false;
    query: string = '';

    /** Services matching the search box (name or description). */
    get filteredServices() {
        const q = this.query.trim().toLowerCase();
        return q ? this.services.filter(s => `${s.name} ${s.description || ''}`.toLowerCase().includes(q)) : this.services;
    }

    trackById(_: number, s: any) { return s.service_id; }

    constructor(
        private location: Location,
        private apiService: ApiService
    ) { }

    ngOnInit() {
        this.fetchServices();
    }

    fetchServices() {
        this.isLoading = true;
        this.loadError = false;
        this.apiService.getServices().subscribe({
            next: (res: any) => {
                this.isLoading = false;
                if (res.status) {
                    this.services = (res.data || [])
                        // Admin can switch a service off; keep those out of the customer list.
                        .filter((s: any) => s.status === undefined || s.status === null || Number(s.status) === 1 || s.status === 'active')
                        .map((s: any) => ({
                            ...s,
                            displayName: this.cleanName(s.name),
                            image_data: this.apiService.getImageUrl(s.display_url || s.image_data) || this.fallbackImage(s.name)
                        }))
                        .sort((a: any, b: any) => a.service_id - b.service_id);
                }
            },
            error: (err) => {
                this.isLoading = false;
                this.loadError = true;
                console.error('Error fetching services:', err);
            }
        });
    }

    /** "📷 Event Photography" -> "Event Photography" (admin names often start with an emoji). */
    private cleanName(name: string): string {
        const clean = String(name || "").replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s+/g, " ").trim();
        return clean || String(name || "").trim();
    }

    private fallbackImage(name: string): string {
        return /cater|chef|food/i.test(name || "") ? "assets/Sliders/Slider2.png" : "assets/Services-New/Services-Bg.png";
    }

    onImgError(ev: Event) {
        const img = ev.target as HTMLImageElement;
        if (!img.src.endsWith("Services-Bg.png")) img.src = "assets/Services-New/Services-Bg.png";
    }

    goBack() {
        this.location.back();
    }
}
