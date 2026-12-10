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
/**
 * Lumière des lampes fixée ICI (10 déc. 20h). Ajouté par code (ModelTheatre.ts), ce script reçoit
 * encore les ANCIENNES valeurs par défaut de ses réglages (vu dans le journal : intensiteLumiere=0.8,
 * portee=140) : les baisses faites dans les @input n'ont jamais été appliquées, et cette lumière
 * blanchissait le haut des piliers et tout le théâtre. Pour régler la lumière, changer ces deux chiffres.
 */
const LUMIERE_INTENSITE = 0.04 // 0.8 = piliers blancs ; 0.12 = bois jaune très clair ; 0.04 = lueur chaude légère
const LUMIERE_PORTEE = 40 // cm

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
  intensiteLumiere: number = 0.012

  @input
  @hint("Portée de la lumière en cm")
  portee: number = 45

  @input
  @hint("Couleur de la lumière (orange de lampe à huile)")
  @widget(new ColorWidget())
  couleur: vec4 = new vec4(1, 0.62, 0.25, 1)

  @input
  @allowUndefined
  @hint("Matière à couleurs par sommet (vertexBaseColorMaterial) : sert à dessiner la flamme lumineuse")
  matiere: Material

  @input
  @hint("Rend le globe de verre invisible pour qu'il ne voile plus la flamme")
  verreClair: boolean = true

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
      this.lampes.push(new Lampe(i, flamme, halo, true, this.couleur, LUMIERE_PORTEE, this.matiere || null))
    }
    const premiere = this.flammes[0] || this.halos[0]
    if (this.verreClair && premiere) eclaircirVerre(premiere.getParent())
    this.camera = trouverCamera()
  }

  private camera: Transform | null = null

  private miseAJour() {
    if (!this.pret) {
      if (this.flammes.length + this.halos.length === 0) return
      this.preparer()
    }
    const dt = Math.min(getDeltaTime(), 0.05)
    const oeil = this.camera ? this.camera.getWorldPosition() : null
    for (const lampe of this.lampes) lampe.avancer(dt, this.force, LUMIERE_INTENSITE, oeil)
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
  // Flamme lumineuse dessinée par code (additive, tournée vers le spectateur) et sa lueur.
  private sprite: Transform | null = null
  private lueur: Transform | null = null

  constructor(
    index: number, private flamme: SceneObject | null, private halo: SceneObject | null,
    avecLumiere: boolean, couleur: vec4, portee: number, matiere: Material | null,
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
    if (flamme && rmvFlamme && matiere) {
      try {
        this.creerFlammeLumineuse(flamme, rmvFlamme, matiere)
        rmvFlamme.enabled = false // l'ancienne flamme pleine laisse la place à la flamme lumineuse
        // Le halo peint (carré posé sur le pilier) blanchissait le bois : la lueur de la flamme le remplace.
        const rmvHalo = halo ? (halo.getComponent("Component.RenderMeshVisual") as RenderMeshVisual) : null
        if (rmvHalo) rmvHalo.enabled = false
      } catch (e) {
        print("[Toone] flamme lumineuse impossible : " + e)
      }
    }
    // Le halo respire aussi en transparence, sur sa propre copie de matière (l'original reste intact).
    const rmv = halo ? (halo.getComponent("Component.RenderMeshVisual") as RenderMeshVisual) : null
    if (rmv && rmv.mainMaterial) {
      const copie = rmv.mainMaterial.clone()
      rmv.mainMaterial = copie
      if (copie.mainPass && copie.mainPass.baseColor) {
        this.matiereHalo = copie
        // Halo peint très atténué : à pleine force il blanchissait tout le pilier.
        this.alphaHalo = copie.mainPass.baseColor.a * 0.3
      }
    }
  }

  /**
   * Flamme de lampe à huile : pied bleuté, cœur blanc-jaune, pointe orange, bords qui s'éteignent en douceur,
   * plus une lueur ronde autour. Couleurs pré-multipliées, mélange additif : le noir est transparent
   * (comme sur l'écran des lunettes), rien ne fait de bord dur.
   */
  private creerFlammeLumineuse(flamme: SceneObject, rmvFlamme: RenderMeshVisual, matiere: Material) {
    const mat = matiere.clone()
    // Transparence normale (le mode additif ne s'affiche pas avec cette matière) : couleur pleine,
    // l'opacité porte l'éclat et s'éteint vers les bords.
    mat.mainPass.blendMode = BlendMode.Normal
    mat.mainPass.depthWrite = false
    mat.mainPass.twoSided = true

    // Taille et position prises sur la flamme d'origine (unités locales de la flamme).
    const mesh = rmvFlamme.mesh
    const mini = mesh ? mesh.aabbMin : new vec3(-0.009, 0, -0.009)
    const maxi = mesh ? mesh.aabbMax : new vec3(0.009, 0.051, 0.009)
    const H = Math.max(1e-4, maxi.y - mini.y)
    const pied = new vec3((mini.x + maxi.x) / 2, mini.y, (mini.z + maxi.z) / 2)

    // 1. La flamme : niveaux de 5 sommets (bord, mi-bord, centre, mi-bord, bord).
    const R = 0.26 * H
    const bas = -0.06 * H
    const haut = 1.3 * H
    const niveaux = 16
    const v: number[] = []
    const ind: number[] = []
    for (let k = 0; k < niveaux; k++) {
      const u = k / (niveaux - 1)
      const r = R * Math.pow(Math.sin(Math.PI * Math.min(1, u)), 0.75) * (1.15 - 0.75 * u)
      const y = bas + u * (haut - bas)
      const c = couleurFlamme(u)
      const mi = [c[0] * 0.7, c[1] * 0.42, c[2] * 0.3]
      const xs = [-r, -0.5 * r, 0, 0.5 * r, r]
      const cs = [[0, 0, 0], mi, c, mi, [0, 0, 0]]
      for (let j = 0; j < 5; j++) v.push(xs[j], y, 0, ...enAlpha(cs[j], mi))
      if (k > 0) {
        for (let j = 0; j < 4; j++) {
          const a = (k - 1) * 5 + j, b = a + 1, c2 = k * 5 + j + 1, d = k * 5 + j
          ind.push(a, b, c2, a, c2, d)
        }
      }
    }
    this.sprite = this.objetMaille(flamme, "Flamme lumineuse", mat, v, ind, pied, 101)

    // 2. La lueur : petit disque ovale à peine visible autour de la flamme
    // (plus grande et plus forte, elle faisait une tache de lumière pâle autour de la flamme).
    const g: number[] = [0, 0, 0, ...enAlpha([0.1, 0.053, 0.017], [1, 0.5, 0.15])]
    const gi: number[] = []
    const n = 20
    const rx = 0.6 * H, ry = 0.8 * H
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      g.push(Math.cos(a) * rx * 0.3, Math.sin(a) * ry * 0.3, 0, ...enAlpha([0.04, 0.018, 0.005], [1, 0.5, 0.15]))
      g.push(Math.cos(a) * rx, Math.sin(a) * ry, 0, ...enAlpha([0, 0, 0], [1, 0.5, 0.15]))
    }
    for (let i = 0; i < n; i++) {
      const p1 = 1 + 2 * i, q1 = 1 + 2 * ((i + 1) % n)
      gi.push(0, p1, q1, p1, p1 + 1, q1 + 1, p1, q1 + 1, q1)
    }
    this.lueur = this.objetMaille(flamme, "Lueur flamme", mat, g, gi, pied.add(new vec3(0, 0.45 * H, 0)), 100)
  }

  private objetMaille(parent: SceneObject, nom: string, mat: Material, v: number[], ind: number[], pos: vec3, ordre: number): Transform {
    const builder = new MeshBuilder([{ name: "position", components: 3 }, { name: "color", components: 4 }])
    builder.topology = MeshTopology.Triangles
    builder.indexType = MeshIndexType.UInt16
    builder.appendVerticesInterleaved(v)
    builder.appendIndices(ind)
    builder.updateMesh()
    const objet = global.scene.createSceneObject(nom)
    objet.setParent(parent)
    objet.layer = parent.layer
    const visuel = objet.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    visuel.mainMaterial = mat
    visuel.mesh = builder.getMesh()
    visuel.renderOrder = ordre // après le verre et le réflecteur transparents, sinon ils la recouvrent
    const t = objet.getTransform()
    t.setLocalPosition(pos)
    return t
  }

  /** Tourne la flamme et sa lueur vers le spectateur, autour de l'axe de la flamme (l'inclinaison reste). */
  private orienter(t: Transform, oeil: vec3) {
    const haut = t.getWorldRotation().multiplyVec3(vec3.up())
    const parent = this.flamme ? this.flamme.getTransform().getWorldRotation() : quat.quatIdentity()
    const axe = parent.multiplyVec3(vec3.up()).normalize()
    let vers = oeil.sub(t.getWorldPosition())
    vers = vers.sub(axe.uniformScale(vers.dot(axe)))
    if (vers.length < 1e-5 || haut.length < 1e-5) return
    t.setWorldRotation(quat.lookAt(vers.normalize(), axe))
  }

  // Petit hasard reproductible (par lampe), sans état partagé.
  private hasard(k: number): number {
    const x = Math.sin(this.graine * 12.9898 + k * 78.233 + this.t * 3.7) * 43758.5453
    return x - Math.floor(x)
  }

  avancer(dt: number, force: number, intensiteLumiere: number, oeil: vec3 | null) {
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
    if (oeil) {
      if (this.sprite) this.orienter(this.sprite, oeil)
      if (this.lueur) this.orienter(this.lueur, oeil)
    }
    if (this.lueur) {
      // La lueur respire avec la flamme mais sans s'étirer avec elle.
      const k = Math.max(0.6, Math.min(1.35, 0.75 + 0.3 * intensite))
      this.lueur.setLocalScale(new vec3(k, k, k))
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

/**
 * Couleur « additive » (noir = rien) vers couleur + opacité : la teinte est ramenée à pleine force,
 * l'opacité porte l'éclat. Un sommet noir prend la teinte voisine avec une opacité nulle (pas de liseré sombre).
 */
function enAlpha(c: number[], voisine: number[]): number[] {
  const m = Math.max(c[0], c[1], c[2])
  if (m < 1e-3) {
    const n = Math.max(1e-3, voisine[0], voisine[1], voisine[2])
    return [voisine[0] / n, voisine[1] / n, voisine[2] / n, 0]
  }
  return [c[0] / m, c[1] / m, c[2] / m, Math.min(1, m)]
}

/** Couleur du centre de la flamme selon la hauteur u (0 = pied, 1 = pointe), pré-multipliée. */
function couleurFlamme(u: number): number[] {
  const arrets: [number, number[]][] = [
    [0.0, [0.05, 0.08, 0.35]], // pied bleuté
    [0.12, [0.35, 0.3, 0.45]],
    [0.25, [1.0, 0.82, 0.45]], // jaune vif
    [0.45, [1.0, 0.97, 0.85]], // cœur blanc-jaune
    [0.68, [1.0, 0.72, 0.28]],
    [0.86, [0.85, 0.36, 0.08]], // orange
    [1.0, [0.25, 0.06, 0.0]], // pointe qui s'éteint
  ]
  for (let i = 1; i < arrets.length; i++) {
    if (u <= arrets[i][0]) {
      const [u0, c0] = arrets[i - 1]
      const [u1, c1] = arrets[i]
      const f = (u - u0) / (u1 - u0)
      return [0, 1, 2].map((j) => c0[j] + (c1[j] - c0[j]) * f)
    }
  }
  return arrets[arrets.length - 1][1]
}

/** Le globe de verre (matière « verre ») devient un reflet additif léger : il ne cache plus la flamme. */
function eclaircirVerre(racine: SceneObject | null) {
  if (!racine) return
  const pile: SceneObject[] = [racine]
  while (pile.length) {
    const o = pile.pop()!
    for (let i = 0; i < o.getChildrenCount(); i++) pile.push(o.getChild(i))
    const rmvs = o.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[]
    for (const rmv of rmvs) {
      const mats = rmv.materials
      let change = false
      for (let i = 0; i < mats.length; i++) {
        if (!mats[i]) continue
        const nom = mats[i].name.toLowerCase()
        if (nom.indexOf("reflet") >= 0) {
          // Réflecteur : clair et lumineux, il faisait une tache de lumière autour de la flamme.
          // Laiton plus sombre, plus transparent et sans lueur propre (sur les lunettes, sombre = discret).
          const r = mats[i].clone()
          const passe = r.mainPass as any
          if (passe.baseColorFactor !== undefined) passe.baseColorFactor = new vec4(0.5, 0.36, 0.18, 0.3)
          if (passe.emissiveFactor !== undefined) passe.emissiveFactor = new vec3(0, 0, 0)
          mats[i] = r
          change = true
          continue
        }
        if (nom.indexOf("verre") < 0) continue
        const m = mats[i].clone()
        // Verre parfaitement clair : on voit la flamme et le réflecteur à travers, sans voile.
        m.mainPass.colorMask = new vec4b(false, false, false, false)
        m.mainPass.depthWrite = false
        mats[i] = m
        change = true
      }
      if (change) rmv.materials = mats
    }
  }
}

/** Première caméra de la scène : la flamme se tourne vers elle. */
function trouverCamera(): Transform | null {
  const pile: SceneObject[] = []
  for (let i = 0; i < global.scene.getRootObjectsCount(); i++) pile.push(global.scene.getRootObject(i))
  while (pile.length) {
    const o = pile.shift()!
    if (o.getComponent("Component.Camera")) return o.getTransform()
    for (let i = 0; i < o.getChildrenCount(); i++) pile.push(o.getChild(i))
  }
  return null
}
