/**
 * Lien simple entre les voix parlées et la musique de cirque :
 * quand une voix parle (présentateur, mode Learn…), la musique de fond (TheatreController) se baisse,
 * puis remonte toute seule quand la voix a fini.
 */
let duckUntil = 0

/** Demande de baisser la musique pendant `seconds` secondes à partir de maintenant. */
export function duckMusicFor(seconds: number): void {
  duckUntil = Math.max(duckUntil, getTime() + seconds)
}

/** La voix s'est arrêtée plus tôt (on a quitté le mode) : la musique peut remonter tout de suite. */
export function releaseMusicDuck(): void {
  duckUntil = 0
}

/** Vrai tant qu'une voix demande que la musique reste basse. */
export function isMusicDucked(): boolean {
  return getTime() < duckUntil
}

/*
 * Discours d'ouverture du présentateur (après le rideau) : lu UNE seule fois par lancement du Lens.
 * Ces valeurs vivent tant que le Lens tourne ; elles repartent à zéro seulement quand on le redémarre.
 */
let introStarted = false
let introDone = false

/** Le discours d'ouverture vient de commencer (il ne sera plus jamais relu). */
export function markIntroStarted(): void {
  introStarted = true
}

/** Vrai si le discours d'ouverture a déjà été lancé depuis le démarrage du Lens. */
export function hasIntroStarted(): boolean {
  return introStarted
}

/** Le discours d'ouverture est fini (ou ne sera pas joué) : le menu du jeu peut apparaître. */
export function markIntroDone(): void {
  introDone = true
}

/** Vrai quand le menu du jeu peut apparaître. */
export function isIntroDone(): boolean {
  return introDone
}
