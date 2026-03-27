import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';

@Component({
  selector: 'app-strichliste',
  standalone: true,
  imports: [CommonModule, RouterModule],
  template: `
    <div class="p-4">
      <h1 class="text-2xl font-bold mb-2">Strichliste</h1>
      <p>Coming Soon...</p>
      <button class="p-button p-component" routerLink="/dashboard">Back to Dashboard</button>
    </div>
  `
})
export class StrichlisteComponent {}
