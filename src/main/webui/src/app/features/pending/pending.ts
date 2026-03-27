import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-pending',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="pending-container">
      <h1>Registration Pending</h1>
      <p>Your account has been created, but it needs to be approved by an administrator.</p>
      <p>Please check back later.</p>
    </div>
  `,
  styles: [`
    .pending-container {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 80vh;
      text-align: center;
    }
  `]
})
export class PendingComponent {}
