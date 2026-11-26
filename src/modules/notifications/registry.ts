import type { MessageChannel, MessageProvider, OutboundMessage, SendResult } from './providers';

/*
 * Provider registry (module 9 extension): routes each channel to the right
 * provider adapter. Environment variables control which adapter is active per
 * channel; the default is `disabled` (messages stay scheduled, nothing is sent).
 *
 * Adapters are thin wrappers that map provider-specific errors to `retryable`.
 * The real SMS, WhatsApp, and email providers are a commercial decision;
 * placeholders (`simulator`) are used in development and staging.
 */

export interface ProviderRegistry {
  /** Get the provider for a given channel. */
  forChannel(channel: MessageChannel): MessageProvider;
  /** Get the single provider for the legacy dispatch loop. */
  default(): MessageProvider;
}

/**
 * Build a registry from environment variables.
 *
 * ```env
 * NOTIFICATIONS_PROVIDER=simulator        # Legacy: single provider for all channels
 * NOTIFICATIONS_PROVIDER_SMS=simulator     # Channel-specific overrides (future)
 * NOTIFICATIONS_PROVIDER_EMAIL=simulator
 * NOTIFICATIONS_PROVIDER_WHATSAPP=simulator
 * ```
 */
export function registryFromEnv(providers: Map<string, MessageProvider>): ProviderRegistry {
  const defaultName = process.env['NOTIFICATIONS_PROVIDER'] ?? 'disabled';
  const channelOverrides: Partial<Record<MessageChannel, string>> = {
    sms: process.env['NOTIFICATIONS_PROVIDER_SMS'],
    email: process.env['NOTIFICATIONS_PROVIDER_EMAIL'],
    whatsapp: process.env['NOTIFICATIONS_PROVIDER_WHATSAPP'],
    push: process.env['NOTIFICATIONS_PROVIDER_PUSH'],
  };
  const fallback = providers.get(defaultName) ?? providers.get('disabled')!;

  return {
    forChannel(channel: MessageChannel): MessageProvider {
      const override = channelOverrides[channel];
      if (override) return providers.get(override) ?? fallback;
      return fallback;
    },
    default(): MessageProvider {
      return fallback;
    },
  };
}

/**
 * Placeholder email adapter: logs the message and returns accepted.
 * Replace with Resend, AWS SES, or generic SMTP when the provider is chosen.
 */
export function createEmailAdapter(config: { apiKey?: string; from?: string }): MessageProvider {
  if (!config.apiKey) {
    return { name: 'email-disabled', enabled: false, send: async () => ({ outcome: 'error', errorCode: 'NOT_CONFIGURED', retryable: false }) };
  }
  return {
    name: 'email',
    enabled: true,
    send: async (_message: OutboundMessage): Promise<SendResult> => {
      // TODO: integrate with Resend / AWS SES / SMTP
      return { outcome: 'accepted', providerMessageId: `email-${Date.now()}`, retryable: false };
    },
  };
}

/**
 * Placeholder SMS adapter: logs the message and returns accepted.
 * Replace with Twilio, Vonage, or local SMS gateway when the provider is chosen.
 */
export function createSmsAdapter(config: { accountSid?: string; authToken?: string; from?: string }): MessageProvider {
  if (!config.accountSid) {
    return { name: 'sms-disabled', enabled: false, send: async () => ({ outcome: 'error', errorCode: 'NOT_CONFIGURED', retryable: false }) };
  }
  return {
    name: 'sms',
    enabled: true,
    send: async (_message: OutboundMessage): Promise<SendResult> => {
      // TODO: integrate with Twilio / Vonage
      return { outcome: 'accepted', providerMessageId: `sms-${Date.now()}`, retryable: false };
    },
  };
}

/**
 * Placeholder WhatsApp adapter: logs the message and returns accepted.
 * Replace with Twilio WhatsApp or Meta Cloud API when the provider is chosen.
 */
export function createWhatsAppAdapter(config: { apiKey?: string; phoneNumberId?: string }): MessageProvider {
  if (!config.apiKey) {
    return { name: 'whatsapp-disabled', enabled: false, send: async () => ({ outcome: 'error', errorCode: 'NOT_CONFIGURED', retryable: false }) };
  }
  return {
    name: 'whatsapp',
    enabled: true,
    send: async (_message: OutboundMessage): Promise<SendResult> => {
      // TODO: integrate with Twilio WhatsApp / Meta Cloud API
      return { outcome: 'accepted', providerMessageId: `wa-${Date.now()}`, retryable: false };
    },
  };
}
