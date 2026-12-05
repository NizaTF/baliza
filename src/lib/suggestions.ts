import { APP_VERSION } from './preferences';
import { safeLocalRemove } from './safeStorage';

export type SuggestionKind = 'suggestion' | 'bug' | 'other';

export interface SuggestionRelayConfig {
  mode: 'web3forms' | 'endpoint' | 'unconfigured';
  endpointUrl: string | null;
  web3formsKey: string | null;
  source: 'env' | 'local' | 'default' | 'none';
}

const RELAY_STORAGE_KEY = 'baliza_suggestion_relay_v1';
const WEB3FORMS_API_URL = 'https://api.web3forms.com/submit';
const DEFAULT_SUGGESTIONS_ENDPOINT = 'https://formspree.io/f/xqpbkkoo';

function readEnvValue(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> })
      ?.env;
    return (env?.[key] ?? '').trim();
  } catch {
    return '';
  }
}

export function sanitizeThirdPartyRelayInput(raw: string): {
  valid: boolean;
  mode: 'web3forms' | 'endpoint' | 'empty';
  normalizedValue: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, mode: 'empty', normalizedValue: '' };
  }

  // Nunca permitir que se introduzca un correo electrónico directamente
  if (trimmed.includes('@') || /^mailto:/i.test(trimmed)) {
    return {
      valid: false,
      mode: 'empty',
      normalizedValue: '',
      error:
        'No pegues tu correo personal directamente. Usa la URL anónima de Formspree, el token de FormSubmit o la clave pública de Web3Forms.',
    };
  }

  // Clave UUID de Web3Forms (sin URL)
  if (/^[a-f0-9-]{24,64}$/i.test(trimmed)) {
    return {
      valid: true,
      mode: 'web3forms',
      normalizedValue: trimmed,
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        mode: 'empty',
        normalizedValue: '',
        error: 'La URL del servicio externo debe usar https://.',
      };
    }
    return {
      valid: true,
      mode: 'endpoint',
      normalizedValue: parsed.toString(),
    };
  } catch {
    return {
      valid: false,
      mode: 'empty',
      normalizedValue: '',
      error:
        'Introduce una URL HTTPS válida (ej. https://formspree.io/f/xxxxxx) o una clave Access Key de Web3Forms.',
    };
  }
}

export function getSavedLocalRelayValue(): string {
  return '';
}

export function saveLocalRelayValue(_raw: string): {
  ok: boolean;
  error?: string;
} {
  safeLocalRemove(RELAY_STORAGE_KEY);
  return {
    ok: false,
    error: 'La configuración del buzón externo está bloqueada.',
  };
}

export function resolveSuggestionRelayConfig(): SuggestionRelayConfig {
  const envWeb3 = sanitizeThirdPartyRelayInput(
    readEnvValue('VITE_WEB3FORMS_ACCESS_KEY')
  );
  if (envWeb3.valid && envWeb3.mode === 'web3forms') {
    return {
      mode: 'web3forms',
      endpointUrl: WEB3FORMS_API_URL,
      web3formsKey: envWeb3.normalizedValue,
      source: 'env',
    };
  }

  const envEndpoint = sanitizeThirdPartyRelayInput(
    readEnvValue('VITE_SUGGESTIONS_FORM_ENDPOINT')
  );
  if (envEndpoint.valid && envEndpoint.mode === 'endpoint') {
    return {
      mode: 'endpoint',
      endpointUrl: envEndpoint.normalizedValue,
      web3formsKey: null,
      source: 'env',
    };
  }

  const defaultCheck = sanitizeThirdPartyRelayInput(
    DEFAULT_SUGGESTIONS_ENDPOINT
  );
  if (defaultCheck.valid && defaultCheck.mode === 'endpoint') {
    return {
      mode: 'endpoint',
      endpointUrl: defaultCheck.normalizedValue,
      web3formsKey: null,
      source: 'default',
    };
  }

  return {
    mode: 'unconfigured',
    endpointUrl: null,
    web3formsKey: null,
    source: 'none',
  };
}

export async function submitSuggestionViaThirdParty(input: {
  kind: SuggestionKind;
  senderName: string;
  message: string;
  honeypot?: string;
}): Promise<{ ok: boolean; error?: string }> {
  // Protección antispam silenciosa
  if (input.honeypot && input.honeypot.trim().length > 0) {
    return { ok: true };
  }

  const trimmedMsg = input.message.trim();
  if (trimmedMsg.length < 5) {
    return {
      ok: false,
      error: 'Escribe un mensaje de al menos 5 caracteres.',
    };
  }

  const relay = resolveSuggestionRelayConfig();
  if (relay.mode === 'unconfigured' || !relay.endpointUrl) {
    return {
      ok: false,
      error:
        'El buzón externo todavía no tiene un enlace o clave configurada por el creador.',
    };
  }

  const kindLabel =
    input.kind === 'bug'
      ? 'Reporte de fallo'
      : input.kind === 'other'
      ? 'Comentario'
      : 'Sugerencia / Idea';
  const cleanName = input.senderName.trim() || 'Jugador anónimo';
  const subject = `[Baliza Hunt v${APP_VERSION}] ${kindLabel} de ${cleanName}`;

  try {
    if (relay.mode === 'web3forms' && relay.web3formsKey) {
      const res = await fetch(relay.endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          access_key: relay.web3formsKey,
          subject,
          from_name: cleanName,
          tipo: kindLabel,
          message: trimmedMsg,
          botcheck: false,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      if (!res.ok || (json && json.success === false)) {
        return {
          ok: false,
          error:
            json?.message ||
            'El servicio externo rechazó el envío. Revisa la clave configurada.',
        };
      }
      return { ok: true };
    }

    const res = await fetch(relay.endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        tipo: kindLabel,
        jugador: cleanName,
        mensaje: trimmedMsg,
        message: trimmedMsg,
        app: 'Baliza Hunt',
        version: APP_VERSION,
        _subject: subject,
        _gotcha: '',
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as {
        error?: string;
        errors?: Array<{ message?: string }>;
      } | null;
      const detail =
        errJson?.errors?.[0]?.message ||
        errJson?.error ||
        `Error HTTP ${res.status}`;
      return {
        ok: false,
        error: `No se pudo enviar (${detail}).`,
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        'No se pudo conectar con el servicio externo. Comprueba tu conexión a internet.',
    };
  }
}
