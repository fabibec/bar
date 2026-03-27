import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SmarthomeService } from '../../core/smarthome.service';
import { AuthService } from '../../core/auth.service';
import { ButtonModule } from 'primeng/button';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule, ButtonModule, FormsModule],
  template: `
    <div class="p-3">

      @if (authService.hasRole('pending') && !authService.hasRole('admin') && !authService.hasRole('user')) {
        <div class="status-alert">
            <i class="pi pi-clock mr-2"></i>
            <span>Account pending approval</span>
        </div>
      }

      <div class="grid-layout">
        <!-- Climate Tile -->
        <div class="dashboard-tile climate-tile">
            <div class="tile-header-overlay">
                <span class="tile-label">Climate</span>
                <div [class]="getLiveIndicatorClass()" [style.background-color]="getLiveIndicatorColor()"></div>
            </div>

            <div class="climate-content">
                <!-- Temperature: Value, Trend, and Unit on one line -->
                <div class="flex align-items-center gap-3 mb-3 no-wrap">
                    <span class="main-metric">{{ shService.temperature() ?? '--' }}</span>
                    <span class="metric-unit">°C</span>
                    <div class="trend-indicator" [style.background-color]="getTrendColor() + '15'">
                        <i [class]="getTrendIcon()" [style.color]="getTrendColor()"></i>
                    </div>
                </div>

                <!-- Humidity: Label above value -->
                <div class="flex flex-column align-items-start">
                    <span class="tile-label-small">Humidity</span>
                    <div class="flex align-items-baseline gap-1">
                        <span class="secondary-metric">{{ shService.humidity() ?? '--' }}</span>
                        <span class="secondary-unit">%</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Heater Tile -->
        @if (authService.hasRole('smarthome_control')) {
            <div class="dashboard-tile heater-tile clickable" [class.is-active]="shService.heaterOn()" (click)="toggleHeater(!shService.heaterOn())">
                <div class="tile-header-overlay relative z-10">
                    <span class="tile-label" [class.text-white]="shService.heaterOn()">Heater</span>
                    <div class="status-dot" [class.on]="shService.heaterOn()"></div>
                </div>

                <div class="tile-center-content">
                    <i class="pi pi-power-off hero-icon" [class.active]="shService.heaterOn()"></i>
                </div>

                <div class="tile-footer-overlay relative z-10">
                    <span class="status-text uppercase tracking-widest font-bold" [class.text-white]="shService.heaterOn()">
                        {{ shService.heaterOn() ? 'Active' : 'Off' }}
                    </span>
                </div>
                <div class="tile-bg-fill"></div>
            </div>
        }

        <!-- Tally Sheet Tile -->
        <div class="dashboard-tile service-tile clickable" routerLink="/strichliste">
            <div class="tile-header-overlay">
                <span class="tile-label">Service</span>
            </div>
            <div class="tile-center-content">
                <i class="pi pi-list hero-icon service-icon"></i>
            </div>
            <div class="tile-footer-overlay">
                <span class="status-text uppercase tracking-widest font-bold">Strichliste</span>
            </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .page-title { margin-bottom: 2rem; font-weight: 800; font-size: 2.2rem; }

    .status-alert {
        display: flex;
        align-items: center;
        padding: 1rem 1.25rem;
        background: rgba(255, 152, 0, 0.1);
        color: #ff9800;
        border-radius: 20px;
        margin-bottom: 2rem;
        font-weight: 600;
    }

    /* THE TILE ENGINE */
    .dashboard-tile {
        background: var(--card-bg);
        border-radius: 28px;
        border: 1px solid var(--app-border);
        box-shadow: var(--app-shadow);
        height: 180px;
        position: relative;
        overflow: hidden;
        transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
    }

    /* CLIMATE LAYOUT */
    .climate-content {
        padding: 3.5rem 1.25rem 1.25rem 1.25rem;
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
        justify-content: center;
    }

    .no-wrap { white-space: nowrap; }

    /* Labels */
    .tile-header-overlay {
        position: absolute;
        top: 1.25rem; left: 1.25rem; right: 1.25rem;
        display: flex; justify-content: space-between; align-items: center;
        z-index: 10;
    }

    .tile-footer-overlay {
        position: absolute;
        bottom: 1.25rem; left: 1.25rem; right: 1.25rem;
        display: flex; justify-content: center;
        z-index: 10;
    }

    .tile-center-content {
        position: absolute;
        inset: 0;
        display: flex; justify-content: center; align-items: center;
        z-index: 5;
    }

    .tile-label { font-size: 0.7rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: var(--text-sec); }
    .tile-label-small { font-size: 0.6rem; font-weight: 800; text-transform: uppercase; color: var(--text-sec); margin-bottom: 2px; }

    /* Metrics - Slightly reduced size for better fit */
    .main-metric { font-size: 2.6rem; font-weight: 800; line-height: 1; letter-spacing: -0.05em; }
    .metric-unit { font-size: 1.2rem; font-weight: 700; color: var(--text-sec); }
    .secondary-metric { font-size: 1.6rem; font-weight: 700; color: var(--text-main); line-height: 1; }
    .secondary-unit { font-size: 0.9rem; font-weight: 700; color: var(--text-sec); }

    .hero-icon { font-size: 4.5rem; color: var(--text-sec); opacity: 0.2; transition: all 0.5s ease; }
    .service-icon { color: var(--p-primary-color); opacity: 0.4; }

    /* Heater State */
    .heater-tile.is-active .tile-bg-fill {
        position: absolute; inset: 0;
        background: #ff9800; z-index: 0; opacity: 1;
        transition: opacity 0.4s ease;
    }
    .tile-bg-fill { opacity: 0; position: absolute; inset: 0; z-index: 0; pointer-events: none; }
    .heater-tile.is-active .hero-icon { color: white; opacity: 1; transform: scale(1.1); }

    /* Smart Indicator */
    .live-dot { width: 8px; height: 8px; border-radius: 50%; }
    .dot-pulse { animation: blink-slow 3s infinite ease-in-out; }
    .dot-alert { animation: blink-fast 1s infinite ease-in-out; }

    @keyframes blink-slow {
        0%, 100% { opacity: 0.2; transform: scale(0.8); }
        50% { opacity: 1; transform: scale(1.1); box-shadow: 0 0 8px rgba(52, 199, 89, 0.4); }
    }
    @keyframes blink-fast {
        0%, 100% { opacity: 0.2; transform: scale(0.8); }
        50% { opacity: 1; transform: scale(1.2); box-shadow: 0 0 10px rgba(255, 59, 48, 0.6); }
    }

    .status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--text-sec); opacity: 0.2; }
    .status-dot.on { background: white; opacity: 1; box-shadow: 0 0 10px white; }
    .trend-indicator { width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1rem; }
    .status-text { font-size: 0.65rem; color: var(--text-sec); }
    .text-white { color: white !important; }
    .clickable { cursor: pointer; }
    .clickable:active { transform: scale(0.96); }
  `]
})
export class DashboardComponent {
  shService = inject(SmarthomeService);
  authService = inject(AuthService);

  getLiveIndicatorClass(): string {
    const hasData = this.shService.temperature() !== null;
    const lowBatt = (this.shService.battery() ?? 100) < 20;
    if (!hasData) return 'live-dot';
    return lowBatt ? 'live-dot dot-alert' : 'live-dot dot-pulse';
  }

  getLiveIndicatorColor(): string {
    const hasData = this.shService.temperature() !== null;
    const lowBatt = (this.shService.battery() ?? 100) < 20;
    if (!hasData) return '#8e8e93';
    return lowBatt ? '#ff3b30' : '#34c759';
  }

  getTrendIcon() {
    const trend = this.shService.tempTrend();
    if (trend === 'warmer') return 'pi pi-arrow-up';
    if (trend === 'colder') return 'pi pi-arrow-down';
    return 'pi pi-minus';
  }

  getTrendColor() {
    const trend = this.shService.tempTrend();
    if (trend === 'warmer') return '#ff3b30';
    if (trend === 'colder') return '#007aff';
    return '#8e8e93';
  }

  toggleHeater(on: boolean) {
    if (on) this.shService.turnHeaterOn();
    else this.shService.turnHeaterOff();
  }
}
