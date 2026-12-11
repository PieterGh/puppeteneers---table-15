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
