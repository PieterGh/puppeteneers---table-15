/**
 * QuinquetsFlamme — fait vaciller les deux lampes à huile du théâtre Grand-Place.
 *
 * À poser sur n'importe quel objet de la scène (par exemple la racine « Theatre » du GLB).
 * Glisser dans « Flammes » : Quinquet_G_flamme et Quinquet_D_flamme.
 * Glisser dans « Halos »   : Quinquet_G_halo et Quinquet_D_halo.
 *
 * Le script ne change que l'échelle des objets (pas de matière, pas de lumière) :
 * presque rien à calculer, et rien ne s'allume si les lampes sont cachées.
 */
@component
export class QuinquetsFlamme extends BaseScriptComponent {
  @input
  @hint("Quinquet_G_flamme, Quinquet_D_flamme")
  flammes: SceneObject[] = []

  @input
  @hint("Quinquet_G_halo, Quinquet_D_halo")
  halos: SceneObject[] = []

  @input
  @hint("Force du vacillement (0 = immobile, 1 = fort)")
  @widget(new SliderWidget(0, 1, 0.05))
  force: number = 0.8

  @input
  @hint("Vitesse du vacillement")
  @widget(new SliderWidget(0.2, 3, 0.1))
  vitesse: number = 1

  private baseFlammes: vec3[] = []
  private baseHalos: vec3[] = []
  private t = 0

  onAwake() {
    this.baseFlammes = this.flammes.map((o) => (o ? o.getTransform().getLocalScale() : vec3.one()))
    this.baseHalos = this.halos.map((o) => (o ? o.getTransform().getLocalScale() : vec3.one()))
    this.createEvent("UpdateEvent").bind(() => this.miseAJour())
  }

  // Somme de sinus décalés : un vacillement irrégulier, différent pour chaque lampe.
  private logged = false
  private logOnce(msg: string) {
    if (this.logged) return
    this.logged = true
    print("[QuinquetsFlamme] actif: " + msg)
  }

  private bruit(t: number, graine: number): number {
    return (
      Math.sin(t * 7.3 + graine * 1.7) * 0.5 +
      Math.sin(t * 13.1 + graine * 3.1) * 0.3 +
      Math.sin(t * 23.7 + graine * 5.3) * 0.2
    )
  }

  private miseAJour() {
    // Quand le script est ajouté par code, les listes sont remplies après onAwake : on relit alors l'échelle de départ.
    if (this.baseFlammes.length !== this.flammes.length || this.baseHalos.length !== this.halos.length) {
      this.baseFlammes = this.flammes.map((o) => (o ? o.getTransform().getLocalScale() : vec3.one()))
      this.baseHalos = this.halos.map((o) => (o ? o.getTransform().getLocalScale() : vec3.one()))
    }
    this.t += getDeltaTime() * this.vitesse
    const f = this.force
    for (let i = 0; i < this.flammes.length; i++) {
      const o = this.flammes[i]
      if (!o) continue
      const n = this.bruit(this.t, i * 2.0)
      const b = this.baseFlammes[i]
      // La flamme s'étire en hauteur et s'amincit un peu quand elle monte.
      const haut = 1 + n * 0.6 * f
      const large = 1 - n * 0.2 * f
      // Dans Lens Studio, le haut du GLB est l'axe Y.
      o.getTransform().setLocalScale(new vec3(b.x * large, b.y * haut, b.z * large))
      this.logOnce("flamme " + i + " " + haut.toFixed(2))
    }
    for (let i = 0; i < this.halos.length; i++) {
      const o = this.halos[i]
      if (!o) continue
      const n = this.bruit(this.t * 0.8, i * 2.0 + 0.5)
      const b = this.baseHalos[i]
      o.getTransform().setLocalScale(b.uniformScale(1 + n * 0.3 * f))
    }
  }
}
