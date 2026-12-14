import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { planpalClient } from './planpalClient';
import { registerPushToken } from './registerPushToken';

/**
 * The five outcomes of push registration. Every native module and the API
 * client are mocked: this asserts the branching and what is sent to
 * `devices.register`, not that a real device receives a push (unverified on
 * hardware, see registerPushToken.ts).
 */
let mockIsDevice = true;
jest.mock('expo-device', () => ({
  get isDevice() {
    return mockIsDevice;
  },
}));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
}));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('./planpalClient', () => ({
  planpalClient: { devices: { register: jest.fn() } },
}));

const notifications = jest.mocked(Notifications);
const register = jest.mocked(planpalClient.devices.register);
const platform = Platform as { OS: string };

describe('registerPushToken', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockIsDevice = true;
    platform.OS = 'ios';
    notifications.getPermissionsAsync.mockResolvedValue({ granted: true } as never);
    notifications.getExpoPushTokenAsync.mockResolvedValue({ data: 'ExponentPushToken[abc]' } as never);
    register.mockResolvedValue(undefined as never);
  });

  it("returns 'unsupported' on a simulator without touching Notifications or the API", async () => {
    mockIsDevice = false;

    await expect(registerPushToken()).resolves.toBe('unsupported');

    expect(notifications.getPermissionsAsync).not.toHaveBeenCalled();
    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  it('skips the permission prompt when permission is already granted', async () => {
    await expect(registerPushToken()).resolves.toBe('registered');

    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it("returns 'denied' and never registers when the permission request is refused", async () => {
    notifications.getPermissionsAsync.mockResolvedValue({ granted: false } as never);
    notifications.requestPermissionsAsync.mockResolvedValue({ granted: false } as never);

    await expect(registerPushToken()).resolves.toBe('denied');

    expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  it("registers after a prompt that is accepted when permission was not yet granted", async () => {
    notifications.getPermissionsAsync.mockResolvedValue({ granted: false } as never);
    notifications.requestPermissionsAsync.mockResolvedValue({ granted: true } as never);

    await expect(registerPushToken()).resolves.toBe('registered');

    expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it("returns 'registered' and sends the token data with 'ios' on iOS", async () => {
    platform.OS = 'ios';

    await expect(registerPushToken()).resolves.toBe('registered');

    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith('ExponentPushToken[abc]', 'ios');
  });

  it("sends 'android' on Android", async () => {
    platform.OS = 'android';

    await expect(registerPushToken()).resolves.toBe('registered');

    expect(register).toHaveBeenCalledWith('ExponentPushToken[abc]', 'android');
  });

  it("sends 'android' on any non-iOS platform", async () => {
    platform.OS = 'web';

    await expect(registerPushToken()).resolves.toBe('registered');

    expect(register).toHaveBeenCalledWith('ExponentPushToken[abc]', 'android');
  });

  it("returns 'conflict' when the API rejects with status 409", async () => {
    register.mockRejectedValue({ status: 409 });

    await expect(registerPushToken()).resolves.toBe('conflict');
  });

  it("returns 'failed' when the API rejects with another status", async () => {
    register.mockRejectedValue({ status: 500 });

    await expect(registerPushToken()).resolves.toBe('failed');
  });

  it("returns 'failed' when getExpoPushTokenAsync throws", async () => {
    notifications.getExpoPushTokenAsync.mockRejectedValue(new Error('no FCM token'));

    await expect(registerPushToken()).resolves.toBe('failed');

    expect(register).not.toHaveBeenCalled();
  });

  it("returns 'failed' for a rejection that is not an object", async () => {
    register.mockRejectedValue('boom');

    await expect(registerPushToken()).resolves.toBe('failed');
  });

  it("returns 'failed' for a null rejection", async () => {
    register.mockRejectedValue(null);

    await expect(registerPushToken()).resolves.toBe('failed');
  });
});
