import { Capacitor } from '@capacitor/core';

/** True only inside the iPhone app (not Safari, not Android). */
export const isIosApp = (): boolean => Capacitor.getPlatform() === 'ios';

/**
 * Push on iPhone needs an Apple push key, the entitlement and an FCM token from
 * the native SDK (the plugin hands back Apple's own token, which our server
 * cannot use). Until those exist the iPhone app does not offer notifications:
 * a switch that does nothing is a rejection (rule 2.1).
 */
export const pushOffered = (): boolean => !isIosApp();
