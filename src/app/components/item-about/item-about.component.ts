import { Component, ElementRef, Input, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';

/**
 * "About" link for a menu/service item card; opens a popup with the item's image and description.
 * Uses a native modal <dialog> so it isn't clipped or offset by the card's overflow/transform,
 * and swallows its own clicks so the card's click handler (add/remove) never fires.
 */
@Component({
  selector: 'app-item-about',
  standalone: true,
  imports: [CommonModule],
  host: { '(click)': '$event.stopPropagation()' },
  template: `
    <button type="button" class="ia-link" aria-haspopup="dialog" [attr.aria-label]="'About ' + name" (click)="show()">
      <i class="bi bi-info-circle"></i> About
    </button>
    <dialog #dlg class="ia-dialog" [attr.aria-label]="'About ' + name" (close)="open = false" (click)="onDialogClick($event)">
      <div class="ia-box" *ngIf="open">
        <button type="button" class="ia-close" aria-label="Close" (click)="dlg.close()"><i class="bi bi-x-lg"></i></button>
        <div class="ia-img">
          <img *ngIf="image && !imageFailed" [src]="image" [alt]="name" (error)="imageFailed = true">
          <i *ngIf="!image || imageFailed" class="bi bi-image"></i>
        </div>
        <div class="ia-body">
          <h3>{{ name }}</h3>
          <p>{{ description?.trim() || 'No description available yet.' }}</p>
        </div>
      </div>
    </dialog>
  `,
  styles: [`
    :host { display: block; }
    .ia-link { display: inline-flex; align-items: center; gap: 5px; padding: 4px 0; border: 0; background: none; color: #c2570c; font-size: 12px; font-weight: 700; cursor: pointer; }
    .ia-link:hover { text-decoration: underline; }
    .ia-dialog { margin: auto; padding: 0; border: 0; width: min(460px, calc(100vw - 32px)); max-width: none; max-height: 88vh; border-radius: 22px; overflow: auto; overscroll-behavior: contain; background: #fff; color: #1d1611; text-align: left; cursor: default; box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .45); }
    .ia-dialog::backdrop { background: rgba(20, 12, 6, .55); }
    .ia-box { position: relative; }
    .ia-close { position: absolute; top: 12px; right: 12px; z-index: 1; width: 36px; height: 36px; border: 0; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, .95); color: #1d1611; cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, .2); }
    .ia-img { height: 260px; max-height: 42vh; display: grid; place-items: center; background: #fff2e6; color: #e8a066; font-size: 48px; }
    .ia-img img { width: 100%; height: 100%; min-height: 0; object-fit: cover; }
    .ia-body { padding: 20px 22px 24px; }
    .ia-body h3 { margin: 0 0 8px; font-size: 20px; font-weight: 800; }
    .ia-body p { margin: 0; font-size: 14.5px; line-height: 1.6; color: #4a3f37; white-space: pre-line; overflow-wrap: anywhere; }
  `]
})
export class ItemAboutComponent {
  @Input() name = '';
  @Input() description: string | null | undefined = '';
  @Input() image: string | null | undefined = '';
  @ViewChild('dlg', { static: true }) dlg!: ElementRef<HTMLDialogElement>;
  open = false;
  imageFailed = false;

  show() {
    this.imageFailed = false;
    this.open = true;
    this.dlg.nativeElement.showModal();
  }

  /** The box fills the dialog, so a click on the dialog element itself is a click on the backdrop. */
  onDialogClick(e: MouseEvent) {
    if (e.target === this.dlg.nativeElement) this.dlg.nativeElement.close();
  }
}
