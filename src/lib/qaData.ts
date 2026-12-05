import { safeLocalRemove } from './safeStorage';

export type QaCategoryKey =
  | 'gameplay'
  | 'gps'
  | 'modes'
  | 'voice'
  | 'account'
  | 'creator';
export type QaCategoryFilter = 'all' | QaCategoryKey;

export interface QaCategoryDef {
  id: QaCategoryKey;
  label: string;
}

export interface QaItem {
  id: string;
  category: QaCategoryKey;
  question: string;
  answer: string;
  isCustom?: boolean;
}

const QA_STORAGE_KEY = 'baliza_qa_entries_v1';

export const QA_CATEGORIES: QaCategoryDef[] = [
  { id: 'gameplay', label: 'Cómo jugar' },
  { id: 'gps', label: 'GPS y móvil' },
  { id: 'modes', label: 'Modos y reglas' },
  { id: 'voice', label: 'Voz y chat' },
  { id: 'account', label: 'Cuenta y datos' },
  { id: 'creator', label: 'Sobre el creador' },
];

export const DEFAULT_QA_ITEMS: QaItem[] = [
  {
    id: 'qa_players_count',
    category: 'gameplay',
    question:
      '¿Cuántos jugadores hacen falta para empezar y cuántos caben en una sala?',
    answer:
      'Hacen falta mínimo 2 jugadores (al menos 1 buscador y 1 fugitivo) para iniciar una sala real. No hay un tope fijo cerrado, aunque lo ideal es jugar en grupos de 3 a 12 personas según el tamaño de la zona. Si quieres probar mapas o reglas por tu cuenta, también existe el Modo Solo con bots desde el panel secreto.',
  },
  {
    id: 'qa_catch_distance',
    category: 'gameplay',
    question:
      '¿Cómo se atrapa o se infecta a un fugitivo? ¿Basta con acercarse en el mapa?',
    answer:
      'Para evitar capturas accidentales por saltos del GPS, entre jugadores humanos no se elimina de forma automática por distancia. Cuando un buscador se acerca a 20 metros o menos de un fugitivo activo aparece un botón rápido en el mapa para atraparlo o infectarlo (con doble toque de confirmación), o también puede marcarlo desde la pestaña Jugadores al pillarlo en persona.',
  },
  {
    id: 'qa_beacon_win',
    category: 'gameplay',
    question:
      '¿Qué es la Baliza de Extracción y cuánto tiempo hay que mantenerla para ganar?',
    answer:
      'Es la bandera verde de victoria alternativa para los fugitivos. Se desbloquea en la recta final de la ronda (si está activada en las reglas): cuando un fugitivo vivo entra en su radio (25 m por defecto) y aguanta dentro durante el tiempo configurado (8 segundos por defecto), la activa y ganan los fugitivos al instante.',
  },
  {
    id: 'qa_gps_privacy',
    category: 'gps',
    question:
      '¿Por qué pide permiso de ubicación (GPS) y qué pasa con mis datos de posición?',
    answer:
      'El GPS es imprescindible para situarte en el mapa de la sala, detectar si entras en la Tormenta o en la Baliza, y calcular distancias en habilidades y Modo Radio. Tu posición en vivo solo se comparte en tiempo real con los participantes de tu sala activa durante la partida, sin cuentas personales ni historial público en la nube.',
  },
  {
    id: 'qa_background_gps',
    category: 'gps',
    question:
      '¿Qué ocurre si minimizo la app, bloqueo la pantalla o pierdo cobertura un momento?',
    answer:
      'La app resincroniza la sala automáticamente al volver a primer plano y puedes activar «Mantener pantalla encendida» en Ajustes para evitar cortes. Si bloqueas el móvil mucho rato, el sistema operativo puede pausar el GPS; además, si la regla de ubicación obligatoria está activa, apagar el GPS durante la partida te delata en el mapa y puede eliminarte tras el margen de aviso.',
  },
  {
    id: 'qa_gps_drift',
    category: 'gps',
    question:
      '¿Por qué a veces mi icono o el de un amigo aparece desplazado unos metros entre edificios?',
    answer:
      'La señal GPS rebota en calles estrechas, soportales o zonas con edificios altos. Baliza Hunt incluye un filtro anti-saltos y suavizado progresivo para descartar lecturas erróneas o teletransportes imposibles, pero un margen natural de entre 5 y 15 metros en exteriores es normal.',
  },
  {
    id: 'qa_game_modes',
    category: 'modes',
    question:
      '¿En qué se diferencian los modos Clásico, Infección y Luz Verde / Luz Roja?',
    answer:
      '• Clásico: los fugitivos ganan aguantando el tiempo o activando la Baliza; quien cae pillado queda eliminado como espectador.\n• Infección: cada fugitivo atrapado pasa al bando buscador para ayudar a cazar, pero al final solo gana quien empezó infectado (Paciente Cero).\n• Luz Verde / Luz Roja: un semáforo sincronizado marca cuándo moverse y cuándo quedarse totalmente quieto; si te mueves en Luz Roja quedas delatado o eliminado según la regla.',
  },
  {
    id: 'qa_abilities_fog',
    category: 'modes',
    question:
      '¿Cómo funcionan la Niebla de guerra, los Señuelos y las Habilidades especiales?',
    answer:
      'Con Niebla de guerra solo ves lo que entra dentro de tu radio cercano o lo que revelen pings y habilidades. Cada jugador tiene cargas limitadas según su rol (recargables recogiendo Drops en el mapa): los fugitivos pueden soltar Señuelos falsos o activar Sigilo para ocultarse temporalmente; los buscadores pueden lanzar un Sonar de área o un Rastreo rápido.',
  },
  {
    id: 'qa_storm_zone',
    category: 'modes',
    question:
      '¿Qué pasa si se cierra el círculo seguro y me quedo fuera en la Tormenta?',
    answer:
      'Al quedar fuera de la zona segura comienza una cuenta atrás de gracia (30 segundos por defecto) y tu posición queda expuesta para los demás jugadores. Si no vuelves dentro del círculo antes de que el contador llegue a cero, la tormenta te elimina automáticamente.',
  },
  {
    id: 'qa_voice_radio',
    category: 'voice',
    question:
      '¿Cómo funcionan la llamada grupal y el Modo Radio por distancia?',
    answer:
      'Todos los jugadores de la sala comparten una misma llamada grupal de voz. Si el anfitrión activa el Modo Radio durante la partida, la voz se escucha nítida cuando estáis cerca y añade filtro y estática progresiva a medida que os alejáis (por defecto con botón de pulsar para hablar). Al acabar la partida en la pantalla final, la estática se quita para hablar con total claridad.',
  },
  {
    id: 'qa_spectator_rules',
    category: 'voice',
    question:
      '¿Qué puede ver y hacer alguien que entra tarde o ya ha sido eliminado?',
    answer:
      'Pasa automáticamente a modo Espectador: ve toda la partida en directo sin niebla de guerra y puede seguir la cámara de cualquier jugador vivo, pero todas las acciones de juego están bloqueadas y su chat queda aislado en un canal exclusivo de espectadores hasta que termine la ronda para evitar dar pistas a los vivos.',
  },
  {
    id: 'qa_no_account_backup',
    category: 'account',
    question:
      '¿Hace falta crear cuenta para jugar y cómo paso mis logros o historial a otro móvil?',
    answer:
      'No hace falta registrarse ni iniciar sesión: tu perfil, logros, cosméticos e historial se guardan de forma local en tu navegador/móvil. Si cambias de teléfono, ve a Ajustes → Datos → Copia de seguridad y traspaso, exporta el archivo .json (o copia el código) e impórtalo en el dispositivo nuevo.',
  },
  {
    id: 'qa_creator_origin',
    category: 'creator',
    question: '¿Cómo y por qué se te ocurrió crear Baliza Hunt?',
    answer:
      'Llevaba varios años dándole vueltas a la idea de fusionar los juegos de escondite y persecución tradicionales con la tecnología GPS actual. Quería crear algo para salir a la calle con amigos, movernos y vivir una experiencia emocionante al aire libre sin depender de cuentas, registros ni descargas pesadas.',
  },
  {
    id: 'qa_creator_favorite_mode',
    category: 'creator',
    question:
      '¿Cuál es tu modo de juego o combinación de reglas favorita para jugar con amigos?',
    answer:
      'Mi combinación favorita es el modo Infección con la Baliza de Extracción activada, niebla de guerra y círculo de tormenta progresivo. Crea momentos increíbles de tensión cuando te quedas sin refugio y ves a los cazadores acercarse por las calles.',
  },
  {
    id: 'qa_creator_street_tips',
    category: 'creator',
    question:
      '¿Qué consejos personales darías para jugar de forma divertida y segura por la calle?',
    answer:
      'Lo más importante es la seguridad ante todo: estad siempre atentos al tráfico, utilizad los pasos de peatones y jugad por zonas peatonales, parques o barrios tranquilos. Además, llevar calzado cómodo y echar un vistazo al mapa antes de empezar os ayudará a planificar vuestras mejores rutas de escape.',
  },
  {
    id: 'qa_creator_roadmap',
    category: 'creator',
    question:
      '¿Qué novedades, modos o ideas te gustaría añadir a Baliza Hunt más adelante?',
    answer:
      'Me encantaría seguir añadiendo nuevos logros y cosméticos desbloqueables, más variantes de habilidades tácticas y mejoras continuas para que la experiencia con grupos grandes sea impecable. ¡Todas las ideas y propuestas que nos enviáis por el buzón son súper bienvenidas!',
  },
  {
    id: 'qa_creator_feedback',
    category: 'creator',
    question:
      '¿Cómo pueden enviarte sugerencias o avisarte si encuentran algún fallo?',
    answer:
      'Puedes mandar tus ideas, sugerencias o reportar cualquier fallo usando el formulario de abajo. Se envía mediante un servicio externo directo al creador sin mostrar ningún correo personal.',
  },
];

export function loadQaItems(): QaItem[] {
  return DEFAULT_QA_ITEMS.map((item) => ({ ...item }));
}

export function saveQaItems(_items: QaItem[]): QaItem[] {
  return DEFAULT_QA_ITEMS.map((item) => ({ ...item }));
}

export function resetQaItems(): QaItem[] {
  safeLocalRemove(QA_STORAGE_KEY);
  return DEFAULT_QA_ITEMS.map((item) => ({ ...item }));
}

export function exportQaAnswersJson(items: QaItem[]): string {
  return JSON.stringify(
    items.map(({ id, category, question, answer }) => ({
      id,
      category,
      question,
      answer: answer.trim(),
    })),
    null,
    2
  );
}
