/**
 * QuinquetsRealistes — deux lampes à huile qui paraissent vivantes.
 *
 * Chaque flamme a son propre caractère :
 *  - un souffle lent (la flamme respire) ;
 *  - un scintillement rapide et irrégulier ;
 *  - de petits courants d'air : la flamme se penche, se tasse, puis se redresse ;
 *  - une vraie lumière ponctuelle chaude qui suit l'intensité de la flamme et éclaire le décor.
 * Les deux lampes ne sont jamais synchronisées. Seules l'échelle, la rotation et l'intensité de
 * la lumière changent : aucun coût de matière, rien à calculer si la lampe est cachée.
 *
 * Utilisation : le script est ajouté par code sur le modèle du théâtre (ModelTheatre.ts), ou à la main
 * sur n'importe quel objet : remplir « Flammes » et « Halos » (même ordre : gauche, droite).
 */
@component
export class QuinquetsRealistes extends BaseScriptComponent {
  @input
  @hint("Quinquet_G_flamme, Quinquet_D_flamme")
  flammes: SceneObject[] = []

  @input
  @hint("Quinquet_G_halo, Quinquet_D_halo (même ordre que les flammes)")
  halos: SceneObject[] = []

  @input
  @hint("Force du vacillement (0 = immobile, 1 = très vivant)")
  @widget(new SliderWidget(0, 1.5, 0.05))
  force: number = 1

  @input
  @hint("Ajoute une vraie lumière chaude par lampe")
  lumieres: boolean = true

  @input
  @hint("Intensité de base de la lumière")
  @widget(new SliderWidget(0, 3, 0.05))
  intensiteLumiere: number = 0.35

  @input
  @hint("Portée de la lumière en cm")
  portee: number = 90

  @input
  @hint("Couleur de la lumière (orange de lampe à huile)")
  @widget(new ColorWidget())
  couleur: vec4 = new vec4(1, 0.62, 0.25, 1)

  private lampes: Lampe[] = []
  private pret = false

  onAwake() {
    this.createEvent("UpdateEvent").bind(() => this.miseAJour())
  }

  // Quand le script est ajouté par code, les listes sont remplies après onAwake : on prépare au premier tour.
  private preparer() {
    this.pret = true
    const n = Math.max(this.flammes.length, this.halos.length)
    for (let i = 0; i < n; i++) {
      const flamme = this.flammes[i] || null
      const halo = this.halos[i] || null
      if (!flamme && !halo) continue
      this.lampes.push(new Lampe(i, flamme, halo, this.lumieres, this.couleur, this.portee))
    }
  }

  private miseAJour() {
    if (!this.pret) {
      if (this.flammes.length + this.halos.length === 0) return
      this.preparer()
    }
    const dt = Math.min(getDeltaTime(), 0.05)
    for (const lampe of this.lampes) lampe.avancer(dt, this.force, this.intensiteLumiere)
  }
}

/** Une lampe : son propre état de flamme, indépendant de l'autre. */
class Lampe {
  private t = 0
  // Scintillement : une cible qui change toutes les quelques dizaines de ms, que la flamme rattrape en douceur.
  private cible = 1
  private vif = 1
  private prochaine = 0
  // Courant d'air : creux d'intensité + inclinaison, avec retour progressif.
  private rafale = 0
  private prochaineRafale: number
  private penche = 0
  private pencheCible = 0

  private baseFlamme: vec3
  private baseHalo: vec3
  private baseRotation: quat
  private lumiere: LightSource | null = null
  private matiereHalo: Material | null = null
  private alphaHalo = 1
  private matiereFlamme: Material | null = null
  private couleurFlamme = new vec4(1, 1, 1, 1)
  private readonly graine: number

  constructor(
    index: number, private flamme: SceneObject | null, private halo: SceneObject | null,
    avecLumiere: boolean, couleur: vec4, portee: number,
  ) {
    this.graine = index * 37.7 + 11.3
    this.t = this.graine // les deux lampes ne sont pas en phase
    this.prochaineRafale = 1.5 + this.hasard(1) * 3
    this.baseFlamme = flamme ? flamme.getTransform().getLocalScale() : vec3.one()
    this.baseHalo = halo ? halo.getTransform().getLocalScale() : vec3.one()
    this.baseRotation = flamme ? flamme.getTransform().getLocalRotation() : quat.quatIdentity()

    if (avecLumiere && flamme) {
      const objet = global.scene.createSceneObject("Lumiere quinquet")
      objet.setParent(flamme)
      objet.layer = flamme.layer
      this.lumiere = objet.createComponent("Component.LightSource") as LightSource
      this.lumiere.lightType = LightType.Point
      this.lumiere.color = new vec3(couleur.r, couleur.g, couleur.b)
      this.lumiere.falloffType = FalloffType.Quadratic
      this.lumiere.falloffRange = portee
    }
    const rmvFlamme = flamme ? (flamme.getComponent("Component.RenderMeshVisual") as RenderMeshVisual) : null
    if (rmvFlamme && rmvFlamme.mainMaterial) {
      const copie = rmvFlamme.mainMaterial.clone()
      rmvFlamme.mainMaterial = copie
      if (copie.mainPass && copie.mainPass.baseColor) {
        this.matiereFlamme = copie
        this.couleurFlamme = copie.mainPass.baseColor
      }
    }
    // Le halo respire aussi en transparence, sur sa propre copie de matière (l'original reste intact).
    const rmv = halo ? (halo.getComponent("Component.RenderMeshVisual") as RenderMeshVisual) : null
    if (rmv && rmv.mainMaterial) {
      const copie = rmv.mainMaterial.clone()
      rmv.mainMaterial = copie
      if (copie.mainPass && copie.mainPass.baseColor) {
        this.matiereHalo = copie
        this.alphaHalo = copie.mainPass.baseColor.a
      }
    }
  }

  // Petit hasard reproductible (par lampe), sans état partagé.
  private hasard(k: number): number {
    const x = Math.sin(this.graine * 12.9898 + k * 78.233 + this.t * 3.7) * 43758.5453
    return x - Math.floor(x)
  }

  avancer(dt: number, force: number, intensiteLumiere: number) {
    this.t += dt

    // 1. Scintillement rapide : on tire une nouvelle cible, la flamme la rattrape en quelques images.
    this.prochaine -= dt
    if (this.prochaine <= 0) {
      this.prochaine = 0.03 + this.hasard(1) * 0.11
      this.cible = 0.35 + this.hasard(2) * 1.3
    }
    this.vif += (this.cible - this.vif) * Math.min(1, dt * 18)

    // 2. Souffle lent : la flamme respire.
    const souffle = Math.sin(this.t * 1.9 + this.graine) * 0.5 + Math.sin(this.t * 0.7 + this.graine * 2.1) * 0.5

    // 3. Courant d'air : creux brusque puis retour lent, avec une inclinaison du côté du vent.
    this.prochaineRafale -= dt
    if (this.prochaineRafale <= 0) {
      this.prochaineRafale = 2 + this.hasard(3) * 4
      this.rafale = 0.35 + this.hasard(4) * 0.35
      this.pencheCible = (this.hasard(5) - 0.5) * 2
    }
    this.rafale = Math.max(0, this.rafale - dt * 1.4)
    if (this.rafale <= 0) this.pencheCible *= Math.max(0, 1 - dt * 2.5)
    this.penche += (this.pencheCible - this.penche) * Math.min(1, dt * 6)

    // Intensité finale entre ~0.2 et ~1.3, toujours un peu vivante.
    let intensite = 1 + (this.vif - 1) * 0.9 * force + souffle * 0.2 * force - this.rafale * force
    intensite = Math.max(0.15, intensite)
    const leger = 1 + (intensite - 1) * 0.5 // pour les halos, un peu moins fort

    if (this.flamme) {
      const b = this.baseFlamme
      // Plus la flamme est forte, plus elle s'étire et s'amincit ; quand elle faiblit, elle se tasse et s'élargit.
      const haut = Math.min(1.9, Math.max(0.35, 1 + (intensite - 1) * 1.8))
      const large = 1 / Math.sqrt(haut)
      const flamme = this.flamme.getTransform()
      flamme.setLocalScale(new vec3(b.x * large, b.y * haut, b.z * large))
      // Inclinaison du vent + petit balancement.
      const angle = (this.penche * 0.5 + Math.sin(this.t * 8.3 + this.graine) * 0.12 + Math.sin(this.t * 13.7 + this.graine) * 0.06) * force
      const angle2 = Math.sin(this.t * 6.1 + this.graine * 1.3) * 0.1 * force
      flamme.setLocalRotation(this.baseRotation.multiply(quat.fromEulerAngles(angle2, 0, angle)))
    }
    if (this.halo) {
      this.halo.getTransform().setLocalScale(this.baseHalo.uniformScale(Math.max(0.5, 0.9 + leger * 0.1 + (leger - 1) * 0.25)))
    }
    if (this.matiereFlamme) {
      const k = Math.min(1.3, 0.55 + 0.45 * intensite)
      const c = this.couleurFlamme
      this.matiereFlamme.mainPass.baseColor = new vec4(c.r * k, c.g * k, c.b * k, c.a)
    }
    if (this.matiereHalo) {
      const c = this.matiereHalo.mainPass.baseColor
      this.matiereHalo.mainPass.baseColor = new vec4(c.r, c.g, c.b, Math.min(1, this.alphaHalo * (0.55 + 0.45 * leger)))
    }
    // La lumière suit la flamme de loin : elle vacille doucement (±20 %) au lieu de flasher.
    if (this.lumiere) {
      const doux = 0.8 + 0.2 * Math.min(1.3, intensite)
      this.lumiere.intensity = Math.max(0, intensiteLumiere * doux)
    }
  }
}
