import { Injectable, inject, signal, effect } from '@angular/core';
import { AuthService } from './auth.service';

export interface ClimateData {
  temperature: number;
  humidity: number;
  battery: number;
  location: string;
  type: 'climate';
  trend: 'warmer' | 'colder' | 'stable';
}

export interface SwitchData {
  output: boolean;
  location: string;
  type: 'switch';
}

@Injectable({
  providedIn: 'root'
})
export class SmarthomeService {
  private authService = inject(AuthService);
  private socket?: WebSocket;

  // Signals for easy UI updates
  humidity = signal<number | null>(null);
  temperature = signal<number | null>(null);
  battery = signal<number | null>(null);
  heaterOn = signal<boolean | null>(null);
  
  // Trend tracking
  tempTrend = signal<'warmer' | 'colder' | 'stable'>('stable');

  constructor() {
    // We use an effect to wait until the token is available before connecting
    effect(() => {
      const token = this.authService.token();
      const roles = this.authService.roles();
      const isPendingOnly = roles.includes('pending') && !roles.includes('user') && !roles.includes('admin');
      
      if (token && !isPendingOnly && !this.socket) {
        this.connect(token);
      }
    });
  }

  private connect(token: string) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const url = `${protocol}//${host}/ws/devices`;

    // Correct Quarkus WebSocket Authentication pattern
    const quarkusHeaderProtocol = encodeURIComponent("quarkus-http-upgrade#Authorization#Bearer " + token);
    
    try {
      this.socket = new WebSocket(url, ["bearer-token-carrier", quarkusHeaderProtocol]);

      this.socket.onopen = () => {
        console.log('Connected to Smarthome WebSocket');
      };

      this.socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          this.handleMessage(data);
        } catch (e) {
          console.error('Error parsing WebSocket message', e);
        }
      };

      this.socket.onclose = () => {
        console.log('Disconnected from Smarthome WebSocket, reconnecting in 5s...');
        this.socket = undefined;
        setTimeout(() => {
          const newToken = this.authService.token();
          if (newToken) this.connect(newToken);
        }, 5000);
      };

      this.socket.onerror = (error) => {
        console.error('WebSocket error:', error);
      };
    } catch (e) {
      console.error('Failed to create WebSocket', e);
    }
  }

  private handleMessage(data: any) {
    if (data.type === 'climate') {
      const climate = data as ClimateData;
      this.humidity.set(climate.humidity);
      this.battery.set(climate.battery);
      this.tempTrend.set(climate.trend || 'stable');
      this.temperature.set(climate.temperature);
    } else if (data.type === 'switch') {
      const sw = data as SwitchData;
      this.heaterOn.set(sw.output);
    }
  }

  turnHeaterOn() {
    this.socket?.send('TURN_ON');
  }

  turnHeaterOff() {
    this.socket?.send('TURN_OFF');
  }
}
