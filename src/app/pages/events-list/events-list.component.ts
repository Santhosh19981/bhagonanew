import { Component, OnInit } from '@angular/core';
import { Location } from '@angular/common';
import { ApiService } from '../../services/api.service';

@Component({
    selector: 'app-events-list',
    templateUrl: './events-list.component.html',
    styleUrl: './events-list.component.scss'
})
export class EventsListComponent implements OnInit {
    events: any[] = [];
    isLoading: boolean = true;
    query: string = '';

    /** Events matching the search box (name or description). */
    get filteredEvents() {
        const q = this.query.trim().toLowerCase();
        return q ? this.events.filter(e => `${e.name} ${e.description || ''}`.toLowerCase().includes(q)) : this.events;
    }

    trackById(_: number, e: any) { return e.event_id; }

    constructor(
        private location: Location,
        private apiService: ApiService
    ) { }

    ngOnInit() {
        this.fetchEvents();
    }

    fetchEvents() {
        this.isLoading = true;
        this.apiService.getEvents().subscribe({
            next: (res: any) => {
                this.isLoading = false;
                if (res.status) {
                    this.events = (res.data || []).map((e: any) => ({
                        ...e,
                        image_url: this.apiService.getImageUrl(e.display_url || e.image_url)
                    })).sort((a: any, b: any) => a.event_id - b.event_id);
                }
            },
            error: (err) => {
                this.isLoading = false;
                console.error('Error fetching events:', err);
            }
        });
    }

    goBack() {
        this.location.back();
    }
}
