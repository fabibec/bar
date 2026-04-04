import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';

@Component({
  selector: 'app-strichliste',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './strichliste.html',
  styleUrl: './strichliste.css'
})
export class StrichlisteComponent {}
