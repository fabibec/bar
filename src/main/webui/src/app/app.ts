import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from './layout/navbar/navbar';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, NavbarComponent],       // <-- 2. Add it to imports
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  protected readonly title = signal('Smart Home'); // Let's rename it!

  // 3. Add the click handler
  testClick() {
    console.log("PrimeNG is working natively!");
  }
}
