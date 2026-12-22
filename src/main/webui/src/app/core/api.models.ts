export const APP_ROLES = ['pending', 'member', 'smarthome', 'treasurer', 'kiosk', 'admin'] as const;

export type AppRole = (typeof APP_ROLES)[number];

export type AuthMode = 'zitadel' | 'dev';

export type TempTrend = 'warmer' | 'colder' | 'stable';

export interface AppConfigDto {
  authMode: AuthMode;
  zitadelIssuer: string;
  zitadelClientId: string;
  zitadelScope: string;
  barName: string;
  passwordLoginEnabled?: boolean;
  registrationEnabled?: boolean;
  googleLoginEnabled?: boolean;
  passkeyLoginEnabled?: boolean;
}

export type IdpProvider = 'google';

export interface PasswordLoginRequest {
  identifier: string;
  password: string;
}

export interface RegisterAccountRequest {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

export interface IdpStartResponse {
  authUrl: string;
}

export interface UserDto {
  id: number;
  username: string;
  displayName: string;
  email: string | null;
  avatarColor: string | null;
  active: boolean;
  roles: AppRole[];
  createdAt: string;
}

export interface DirectoryUserDto {
  id: number;
  displayName: string;
  avatarColor: string | null;
}

export interface DevUserDto {
  id: number;
  username: string;
  displayName: string;
  avatarColor: string | null;
  roles: AppRole[];
}

export interface ApproveUserRequest {
  roles?: AppRole[];
}

export interface UpdateRolesRequest {
  roles: AppRole[];
}

export interface UpdateUserRequest {
  displayName?: string;
  email?: string;
  avatarColor?: string;
  active?: boolean;
}

export interface DeviceSnapshotDto {
  type: 'snapshot';
  relayOnline: boolean;
  relayOn: boolean;
  lastError: string | null;
  temperature: number | null;
  humidity: number | null;
  battery: number | null;
  trend: TempTrend;
  autoEnabled: boolean;
  targetTemperature: number;
  hysteresisC: number;
  timerRemainingSeconds: number;
  timerActive: boolean;
  shutdownTime: string | null;
  updatedAt: string | null;
}

export interface HeatingConfigPayload {
  targetTemperature?: number;
  hysteresisC?: number;
  shutdownTime?: string;
}

export type WsCommandPayload =
  | { type: 'TOGGLE' }
  | { type: 'TURN_ON' }
  | { type: 'TURN_OFF' }
  | { type: 'SET_AUTO'; enabled: boolean }
  | { type: 'ADJUST_TARGET'; delta?: number; value?: number }
  | { type: 'ADJUST_TIMER'; deltaHours: number }
  | ({ type: 'SET_CONFIG' } & HeatingConfigPayload);

export interface ApiErrorDto {
  code: string;
  message: string;
}

export const HEATING_BOUNDS = {
  minTempC: -40,
  maxTempC: 80,
  minTargetC: 10,
  maxTargetC: 30,
  minHysteresisC: 0.1,
  maxHysteresisC: 3.0,
  maxTimerSeconds: 12 * 3600,
} as const;

const APP_ROLE_SET = new Set<string>(APP_ROLES);
const TREND_SET = new Set<string>(['warmer', 'colder', 'stable']);
const SHUTDOWN_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableFiniteNumber(value: unknown, min: number, max: number): value is number | null {
  if (value === null || value === undefined) {
    return true;
  }
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && APP_ROLE_SET.has(value);
}

export function isTempTrend(value: unknown): value is TempTrend {
  return typeof value === 'string' && TREND_SET.has(value);
}

function isOptionalBoolean(value: unknown): value is boolean | undefined {
  return value === undefined || typeof value === 'boolean';
}

export function isAppConfigDto(value: unknown): value is AppConfigDto {
  if (!isRecord(value)) {
    return false;
  }
  const mode = value['authMode'];
  if (mode !== 'zitadel' && mode !== 'dev') {
    return false;
  }
  return (
    typeof value['zitadelIssuer'] === 'string' &&
    typeof value['zitadelClientId'] === 'string' &&
    typeof value['zitadelScope'] === 'string' &&
    typeof value['barName'] === 'string' &&
    isOptionalBoolean(value['passwordLoginEnabled']) &&
    isOptionalBoolean(value['registrationEnabled']) &&
    isOptionalBoolean(value['googleLoginEnabled']) &&
    isOptionalBoolean(value['passkeyLoginEnabled'])
  );
}

export function isUserDto(value: unknown): value is UserDto {
  if (!isRecord(value)) {
    return false;
  }
  if (
    typeof value['id'] !== 'number' ||
    !Number.isInteger(value['id']) ||
    value['id'] <= 0 ||
    typeof value['username'] !== 'string' ||
    typeof value['displayName'] !== 'string' ||
    typeof value['active'] !== 'boolean' ||
    typeof value['createdAt'] !== 'string'
  ) {
    return false;
  }
  if (value['email'] !== null && typeof value['email'] !== 'string') {
    return false;
  }
  if (value['avatarColor'] !== null && typeof value['avatarColor'] !== 'string') {
    return false;
  }
  if (!Array.isArray(value['roles'])) {
    return false;
  }
  return value['roles'].every((role) => isAppRole(role));
}

export function isIdpStartResponse(value: unknown): value is IdpStartResponse {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value['authUrl'] === 'string' && value['authUrl'].length > 0;
}

export function isApiErrorDto(value: unknown): value is ApiErrorDto {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value['code'] === 'string' && typeof value['message'] === 'string';
}

/**
 * Unwraps the backend error envelope `{"error":{"code","message"}}` (bar.app.common.ErrorResponse),
 * used by HTTP error responses and WebSocket error frames alike.
 */
export function parseApiError(value: unknown): ApiErrorDto | null {
  if (!isRecord(value) || !isApiErrorDto(value['error'])) {
    return null;
  }
  return value['error'];
}

/** Non-blank backend message from a failed HTTP call (e.g. HttpErrorResponse), or null. */
export function apiErrorMessage(err: unknown): string | null {
  const message = parseApiError(isRecord(err) ? err['error'] : undefined)?.message.trim() ?? '';
  return message.length > 0 ? message : null;
}

export function isValidDeviceSnapshot(value: unknown): value is DeviceSnapshotDto {
  if (!isRecord(value)) {
    return false;
  }
  if (value['type'] !== 'snapshot') {
    return false;
  }
  if (
    typeof value['relayOnline'] !== 'boolean' ||
    typeof value['relayOn'] !== 'boolean' ||
    typeof value['autoEnabled'] !== 'boolean' ||
    typeof value['timerActive'] !== 'boolean'
  ) {
    return false;
  }
  if (
    value['lastError'] !== null &&
    value['lastError'] !== undefined &&
    typeof value['lastError'] !== 'string'
  ) {
    return false;
  }
  if (
    !isNullableFiniteNumber(value['temperature'], HEATING_BOUNDS.minTempC, HEATING_BOUNDS.maxTempC)
  ) {
    return false;
  }
  if (!isNullableFiniteNumber(value['humidity'], 0, 100)) {
    return false;
  }
  if (!isNullableFiniteNumber(value['battery'], 0, 100)) {
    return false;
  }
  if (!isTempTrend(value['trend'])) {
    return false;
  }
  if (
    !isFiniteInRange(
      value['targetTemperature'],
      HEATING_BOUNDS.minTargetC,
      HEATING_BOUNDS.maxTargetC,
    )
  ) {
    return false;
  }
  if (
    !isFiniteInRange(
      value['hysteresisC'],
      HEATING_BOUNDS.minHysteresisC,
      HEATING_BOUNDS.maxHysteresisC,
    )
  ) {
    return false;
  }
  if (
    !isFiniteInRange(value['timerRemainingSeconds'], 0, HEATING_BOUNDS.maxTimerSeconds) ||
    !Number.isInteger(value['timerRemainingSeconds'])
  ) {
    return false;
  }
  const shutdownTime = value['shutdownTime'];
  if (shutdownTime !== null && shutdownTime !== undefined) {
    if (typeof shutdownTime !== 'string' || !SHUTDOWN_TIME_REGEX.test(shutdownTime)) {
      return false;
    }
  }
  const updatedAt = value['updatedAt'];
  if (updatedAt !== null && updatedAt !== undefined && typeof updatedAt !== 'string') {
    return false;
  }
  return true;
}

export function isValidShutdownTime(value: string): boolean {
  return SHUTDOWN_TIME_REGEX.test(value);
}
