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
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css'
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
