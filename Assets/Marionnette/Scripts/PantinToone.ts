/**
 * PantinToone — monte la marionnette importée en pantin physique.
 *
 * Au démarrage, le script prend le modèle importé (hiérarchie Tete > Torse > membres),
 * le met à l'échelle, puis crée un corps physique par pièce rigide. La tête (avec
 * chapeau et tringle) est tenue : elle suit la cible donnée par `poserTringle`.
 * Les 9 autres pièces sont des corps dynamiques reliés à leur parent par une
 * contrainte placée sur leur pivot. Les butées des articulations sont celles de
 * la fiche (radians, relatives au parent).
 *
 * Les 4 pièces d'habits sont simulées en tissu (accrochées par les couleurs de
 * sommet noire et grise : les deux rangs du haut) ou, si le tissu n'est pas
 * disponible, en volets articulés.
 *
 * Repère du modèle : +X = gauche de la marionnette (_G), +Y = haut, +Z = devant.
 */

const HAUTEUR_MODELE_CM = 85 // des pieds au chapeau, à l'échelle d'origine
const RAPPORT_TRINGLE = 110.28 / 85 // hauteur totale (avec la tringle) / hauteur de la marionnette

const HABITS_AUTO = 0
const HABITS_TISSU = 1
const HABITS_VOLETS = 2
const HABITS_FIGES = 3
const HABITS_GUIDES = 4

/**
 * Un pan d'habit guidé par le corps (sans simulation de tissu) : il pend de son bord du haut,
 * a du poids et un peu d'inertie, suit le haut du bras (ailerons) ou s'écarte des cuisses
 * (pans avant / arrière). Il ne peut ni s'envoler, ni s'étirer, ni se déchirer.
 */
class PanGuide {
  tr: Transform
  /** Rotation locale du pivot, au repos, dans le repère du torse. */
  reposLocal: quat
  /** Direction pivot → centre du pan, au repos, dans le repère du torse (unitaire). */
  basLocal: vec3
  /** Direction actuelle du pan, en monde (lissée par un ressort). */
  dir: vec3 = null
  vit: vec3 = vec3.zero()
  /** Ailerons : le haut du bras qu'ils enveloppent, et sa direction au repos (épaule → coude). */
  bras: Piece = null
  avantBras: Piece = null
  brasReposLocal: vec3 = null
  /** Pans avant / arrière : les cuisses à laisser passer. +1 devant, -1 derrière. */
  cuisses: {cuisse: Piece; tibia: Piece; repos: vec3}[] = []
  /** Vers l'extérieur du corps, du côté de ce pan (repère du torse, unitaire). */
  dehors: vec3 = null
  sens = 0
  angleMax = 1.2
}

type DefPiece = {
  nom: string
  parent: string | null
  masse: number
  /** "rotule" = contrainte point + butées sur 3 axes, "charniere" = contrainte charnière. */
  liaison: "tenue" | "rotule" | "charniere"
  /** Axe de la charnière dans le repère du modèle. */
  axe?: "x" | "z"
  /** Butée avant/arrière (autour de X) : positif = le bas de la pièce part vers l'arrière. */
  avant: [number, number]
  /** Butée de côté (autour de Z) : positif = vers l'extérieur du corps. */
  cote: [number, number]
  /** Vrille maximale autour de l'axe de la pièce. */
  vrille: number
  /** +1 pièce gauche, -1 pièce droite, 0 pièce centrale. */
  flanc: number
  forme: "boite" | "capsule" | "sphere"
}

const PIECES: DefPiece[] = [
  {nom: "Tete", parent: null, masse: 0, liaison: "tenue", avant: [0, 0], cote: [0, 0], vrille: 0, flanc: 0, forme: "sphere"},
  {nom: "Torse", parent: "Tete", masse: 1.0, liaison: "rotule", avant: [-0.2, 0.2], cote: [-0.2, 0.2], vrille: 0.08, flanc: 0, forme: "boite"},
  // Coude près du corps (25° d'écart au plus) : la ficelle de la main ramène le bras devant lui,
  // pas en aile sur le côté, et le haut du bras reste dans son pan de cape.
  {nom: "Bras_D", parent: "Torse", masse: 0.12, liaison: "rotule", avant: [-0.9, 0.9], cote: [-0.06, 0.45], vrille: 0.15, flanc: -1, forme: "capsule"},
  {nom: "Bras_G", parent: "Torse", masse: 0.12, liaison: "rotule", avant: [-0.9, 0.9], cote: [-0.06, 0.45], vrille: 0.15, flanc: 1, forme: "capsule"},
  {nom: "AvantBras_D", parent: "Bras_D", masse: 0.1, liaison: "charniere", axe: "x", avant: [-1.3, 0.05], cote: [-0.3, 0.3], vrille: 0.3, flanc: -1, forme: "capsule"},
  {nom: "AvantBras_G", parent: "Bras_G", masse: 0.1, liaison: "charniere", axe: "x", avant: [-1.3, 0.05], cote: [-0.3, 0.3], vrille: 0.3, flanc: 1, forme: "capsule"},
  {nom: "Cuisse_D", parent: "Torse", masse: 0.25, liaison: "rotule", avant: [-2.4, 0.8], cote: [-0.18, 0.18], vrille: 0.1, flanc: -1, forme: "capsule"},
  {nom: "Cuisse_G", parent: "Torse", masse: 0.25, liaison: "rotule", avant: [-2.4, 0.8], cote: [-0.18, 0.18], vrille: 0.1, flanc: 1, forme: "capsule"},
  {nom: "Tibia_D", parent: "Cuisse_D", masse: 0.25, liaison: "charniere", axe: "x", avant: [-0.05, 2.2], cote: [-0.1, 0.1], vrille: 0.3, flanc: -1, forme: "capsule"},
  {nom: "Tibia_G", parent: "Cuisse_G", masse: 0.25, liaison: "charniere", axe: "x", avant: [-0.05, 2.2], cote: [-0.1, 0.1], vrille: 0.3, flanc: 1, forme: "capsule"}
]

/** Habits : en mode volets, chacun devient une plaque articulée en haut. */
const HABITS: DefPiece[] = [
  {nom: "Pan_avant", parent: "Torse", masse: 0.05, liaison: "charniere", axe: "x", avant: [-1.1, 0.03], cote: [-0.3, 0.3], vrille: 0.3, flanc: 0, forme: "boite"},
  {nom: "Pan_arriere", parent: "Torse", masse: 0.05, liaison: "charniere", axe: "x", avant: [-0.03, 1.1], cote: [-0.3, 0.3], vrille: 0.3, flanc: 0, forme: "boite"},
  {nom: "Aileron_D", parent: "Torse", masse: 0.04, liaison: "charniere", axe: "z", avant: [-0.3, 0.3], cote: [-0.05, 1.2], vrille: 0.3, flanc: -1, forme: "boite"},
  {nom: "Aileron_G", parent: "Torse", masse: 0.04, liaison: "charniere", axe: "z", avant: [-0.3, 0.3], cote: [-0.05, 1.2], vrille: 0.3, flanc: 1, forme: "boite"}
]

class Piece {
  def: DefPiece
  visuel: SceneObject
  objet: SceneObject
  tr: Transform
  corps: BodyComponent
  dynamique: boolean
  /** Taille de la boîte englobante, en cm monde. */
  taille: vec3
  /** Pivot (articulation) dans le repère local du corps. */
  pivotLocal: vec3
}

class Articulation {
  enfant: Piece
  parent: Piece
  /** Bornes du vecteur de rotation (x = avant/arrière, y = vrille, z = côté), repère du parent. */
  min: vec3
  max: vec3
  contrainte: ConstraintComponent
  /** Le pivot de l'enfant, dans le repère du parent (mesuré au repos). */
  pivotDansParent: vec3
}

/** Une jambe, pour le contact avec le sol. */
class Jambe {
  cuisse: Piece
  tibia: Piece
  /** Le genou, dans le repère local de la cuisse. */
  genouDansCuisse: vec3
  /** Direction hanche → genou, repère local de la cuisse. */
  dirCuisse: vec3
  l1: number
  /** Sous le talon et au bout du pied, repère local du tibia. */
  semelleLocal: vec3
  pointeLocal: vec3
  /** Tout le dessous de la botte (semelle, pointe, talon, coins), repère local du tibia. */
  dessousLocal: vec3[]
  /** Direction genou → semelle, repère local du tibia. */
  dirTibia: vec3
  l2: number
  /** Distance hanche-pied la plus courte (genou plié au maximum). */
  dMin: number
  pose = false
  ancre: vec3 = null
}

class BoutDeBras {
  piece: Piece
  parent: Piece
  boutLocal: vec3
}

export class Attache {
  nom: string
  piece: Piece
  /** Point d'accroche dans le repère local du corps. */
  local: vec3
  /** Vecteur du haut de la tringle vers ce point, au repos, dans le repère de la marionnette (cm). */
  reposDepuisTringle: vec3
}

@component
export class PantinToone extends BaseScriptComponent {
  @input
  @hint("L'objet du modèle importé (celui qui contient Tete, Torse, etc.).")
  modele: SceneObject

  @input
  @hint("Hauteur de la marionnette en cm, des pieds au chapeau (85 = taille d'origine).")
  hauteurCm: number = 45

  @ui.separator
  @ui.label("Physique")
  @input
  @hint("Gravité en cm/s² (980 = gravité terrestre).")
  gravite: number = 980

  @input
  @hint("Fréquence de simulation (60, 120, 180 ou 240). Plus haut = petites pièces plus stables.")
  frequenceSimulation: number = 120

  @input
  @hint("Frein sur le balancement des membres (0 = aucun, 1 = maximum).")
  amortissement: number = 0.25

  @input
  @hint("Vitesse de retour quand une articulation dépasse sa butée (1/s).")
  raideurButee: number = 14

  @input
  @hint("Affiche les corps et les contraintes en fil de fer.")
  debugPhysique: boolean = false

  @ui.separator
  @ui.label("Habits")
  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Auto (tissu, sinon volets)", 0),
      new ComboBoxItem("Tissu", 1),
      new ComboBoxItem("Volets articulés", 2),
      new ComboBoxItem("Figés", 3),
      new ComboBoxItem("Guidés par le corps", 4)
    ])
  )
  habits: number = 0

  @input
  @hint("Gravité du tissu en cm/s². 400 = la cape tombe sans s'allonger ; 980 (réelle) l'étire vers les pieds ; très bas = elle flotte.")
  graviteTissu: number = 400

  @input
  @hint("0 à 1. À 1 la cape garde sa longueur.")
  tissuRaideurEtirement: number = 1

  @input
  @hint("0 à 1. Plus haut = tissu plus épais, moins de plis cassés.")
  tissuRaideurFlexion: number = 0.15

  @input
  tissuMasse: number = 1

  @input
  @hint("Freinage par l'air (0 à 1). Plus haut = la cape se calme plus vite et ne s'envole pas.")
  tissuFrottement: number = 0.5

  @input
  @hint("Passes de calcul par image. 20 = bon compromis tenue / coût sur les lunettes.")
  tissuIterations: number = 20

  @input
  @hint("Accélération maximale du tissu en cm/s². Bas = la cape suit le corps sans être projetée ni s'étirer quand il saute.")
  tissuAccelMax: number = 1500

  private pieces: {[nom: string]: Piece} = {}
  private articulations: Articulation[] = []
  private attaches: {[nom: string]: Attache} = {}
  private tete: Piece
  private echelleModele = 1
  private groupe: SceneObject
  private filtre: Physics.Filter
  private calque: LayerSet
  private hautTringleLocal = vec3.zero() // dans le repère du corps de la tête
  private cibleHaut: vec3 = null
  private cibleRot: quat = null
  private pret = false
  private modeHabits = HABITS_FIGES
  private tissus: ClothVisual[] = []
  private pansGuides: PanGuide[] = []
  /** Devant du pantin, dans le repère du torse (unitaire, horizontal). */
  private devantLocal = new vec3(0, 0, 1)
  private descendants: {[nom: string]: Piece[]} = {}
  private jamaisPose = true
  private sauter = false
  /** Hauteur (y monde) de la surface sous le pantin, ou null s'il n'y en a pas. */
  private sol: number = null
  private jambes: Jambe[] = []
  private boutsDeBras: BoutDeBras[] = []
  /** Hauteur minimale de l'origine de la tête au-dessus du sol (pantin assis). */
  private gardeAssise = 0
  /** Du haut de la tringle aux semelles, pantin pendu droit. */
  private debout = 0
  private solTissu: SceneObject = null

  onAwake() {
    if (!this.modele) {
      print("PantinToone : le modèle n'est pas branché.")
      return
    }
    try {
      this.construire()
      this.pret = true
    } catch (e) {
      print("PantinToone : échec du montage — " + e)
      return
    }
    this.createEvent("UpdateEvent").bind(() => this.surMiseAJour())
    this.createEvent("LateUpdateEvent").bind(() => {
      this.borner()
      this.poserAuSol()
      this.guiderHabits()
    })
  }

  // ---------------------------------------------------------------- API publique

  /** Vrai quand le pantin est monté. */
  estPret(): boolean {
    return this.pret
  }

  /** Rapport d'échelle par rapport au modèle d'origine (85 cm). */
  echelle(): number {
    return this.echelleModele
  }

  /** Position monde actuelle du haut de la tringle. */
  hautTringle(): vec3 {
    return this.tete.tr.getWorldTransform().multiplyPoint(this.hautTringleLocal)
  }

  /** Rotation monde actuelle de la tête. */
  rotationTete(): quat {
    return this.tete.tr.getWorldRotation()
  }

  /** Donne la cible de la tringle : position du haut de la tringle et orientation de la marionnette. */
  poserTringle(haut: vec3, rot: quat) {
    if (this.jamaisPose) {
      // Première pose : le pantin y va d'un bloc, sans être traîné par la tête.
      this.jamaisPose = false
      this.sauter = true
    }
    this.cibleHaut = haut
    this.cibleRot = rot
  }

  /** La prochaine pose se fait d'un bloc : tout le pantin est déplacé, sans être traîné par la tête. */
  placerDUnBloc() {
    this.sauter = true
  }

  /**
   * Donne la hauteur (y monde) de la surface sous le pantin : sol ou table. Les pieds s'y posent,
   * les genoux plient quand la tringle descend, et le pantin ne passe jamais dessous.
   */
  poserSol(y: number) {
    this.sol = y
  }

  /** Plus de surface : le pantin pend librement. */
  retirerSol() {
    this.sol = null
    for (const j of this.jambes) j.pose = false
  }

  /** Hauteur de la surface connue, ou null. */
  hauteurSol(): number {
    return this.sol
  }

  /** Distance du haut de la tringle aux semelles quand le pantin pend droit (cm). */
  hauteurDebout(): number {
    return this.debout
  }

  /** Nombre de pieds posés sur la surface (0, 1 ou 2). */
  piedsPoses(): number {
    let n = 0
    for (const j of this.jambes) if (j.pose) n++
    return n
  }

  /** Point d'accroche d'une ficelle : "mainD", "mainG", "genouD" ou "genouG". */
  attache(nom: string): Attache {
    return this.attaches[nom] || null
  }

  /** Position monde d'un point d'accroche. */
  positionAttache(a: Attache): vec3 {
    return a.piece.tr.getWorldTransform().multiplyPoint(a.local)
  }

  /**
   * Ficelle : si elle est tendue (plus longue que `longueur`), tire le membre vers `doigt`.
   * Renvoie vrai si la ficelle est tendue.
   */
  tirer(a: Attache, doigt: vec3, longueur: number, dt: number): boolean {
    if (!this.pret || dt <= 0) return false
    const pa = this.positionAttache(a)
    const delta = doigt.sub(pa)
    const dist = delta.length
    if (dist <= longueur || dist < 1e-4) return false
    const n = delta.uniformScale(1 / dist)
    const corps = a.piece.corps
    const r = pa.sub(a.piece.tr.getWorldPosition())
    const vPoint = corps.velocity.add(corps.angularVelocity.cross(r))
    const etirement = dist - longueur
    const vCible = Math.min((0.6 * etirement) / dt, 220)
    const vn = vPoint.dot(n)
    if (vn >= vCible) return true
    // Masse effective d'une tige mince tirée en ce point (sous-estimée : pas de dépassement).
    const rxn = r.cross(n)
    const l = Math.max(a.piece.taille.y, 1)
    const masseEff = a.piece.def.masse / (1 + (12 * rxn.dot(rxn)) / (l * l))
    corps.addForceAt(n.uniformScale(masseEff * (vCible - vn)), r, Physics.ForceMode.Impulse)
    return true
  }

  /** Mode d'habits réellement utilisé : "tissu", "volets" ou "figés". */
  habitsUtilises(): string {
    if (this.modeHabits === HABITS_GUIDES) return "guidés"
    return this.modeHabits === HABITS_TISSU ? "tissu" : this.modeHabits === HABITS_VOLETS ? "volets" : "figés"
  }

  // ---------------------------------------------------------------- Montage

  private construire() {
    const racine = this.getSceneObject()
    this.echelleModele = Math.max(this.hauteurCm, 5) / HAUTEUR_MODELE_CM
    // Taille : on mesure la marionnette telle qu'elle est dans la scène (quelle que soit
    // l'échelle laissée sur le modèle ou sur une pièce) et on la ramène à `hauteurCm`.
    const haut = racine.getTransform().up
    let bas = Infinity
    let sommet = -Infinity
    for (const def of PIECES) {
      const v = this.trouver(this.modele, def.nom)
      if (!v) throw new Error("pièce introuvable : " + def.nom)
      const rmv = v.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
      const mn = rmv.localAabbMin()
      const mx = rmv.localAabbMax()
      const m = v.getTransform().getWorldTransform()
      for (let i = 0; i < 8; i++) {
        const coin = new vec3(i & 1 ? mx.x : mn.x, i & 2 ? mx.y : mn.y, i & 4 ? mx.z : mn.z)
        const h = m.multiplyPoint(coin).dot(haut)
        bas = Math.min(bas, h)
        sommet = Math.max(sommet, h)
      }
    }
    const hauteurActuelle = sommet - bas // des pieds au haut de la tringle
    if (!(hauteurActuelle > 1e-4)) throw new Error("modèle de taille nulle")
    const trModele = this.modele.getTransform()
    const facteur = (Math.max(this.hauteurCm, 5) * RAPPORT_TRINGLE) / hauteurActuelle
    trModele.setLocalScale(trModele.getLocalScale().uniformScale(facteur))

    // Un monde physique à part : sa gravité, sa fréquence, pas de sol caché à y = 0.
    const monde = racine.createComponent("Physics.WorldComponent") as WorldComponent
    const reglages = Physics.WorldSettingsAsset.create()
    reglages.gravity = new vec3(0, -this.gravite, 0)
    reglages.simulationRate = Math.min(240, Math.max(30, Math.round(this.frequenceSimulation / 30) * 30))
    monde.worldSettings = reglages

    // Les pièces du pantin ne se cognent pas entre elles : les butées font ce travail.
    this.calque = LayerSet.makeUnique()
    this.filtre = Physics.Filter.create()
    this.filtre.skipLayers = this.calque

    this.groupe = global.scene.createSceneObject("Corps")
    this.groupe.setParent(racine)
    const trGroupe = this.groupe.getTransform()
    trGroupe.setWorldPosition(racine.getTransform().getWorldPosition())
    trGroupe.setWorldRotation(racine.getTransform().getWorldRotation())
    trGroupe.setWorldScale(new vec3(1, 1, 1))

    // 1. Mesures, avant de toucher à la hiérarchie.
    const mesures: {[nom: string]: {visuel: SceneObject; centre: vec3; taille: vec3; pivot: vec3; rot: quat}} = {}
    const toutes = PIECES.concat(HABITS)
    for (const def of toutes) {
      const visuel = this.trouver(this.modele, def.nom)
      if (!visuel) throw new Error("pièce introuvable : " + def.nom)
      const rmv = visuel.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
      if (!rmv) throw new Error("pas de maillage sur " + def.nom)
      const tr = visuel.getTransform()
      const mn = rmv.localAabbMin()
      const mx = rmv.localAabbMax()
      const ech = tr.getWorldScale()
      mesures[def.nom] = {
        visuel: visuel,
        centre: tr.getWorldTransform().multiplyPoint(mn.add(mx).uniformScale(0.5)),
        taille: new vec3((mx.x - mn.x) * ech.x, (mx.y - mn.y) * ech.y, (mx.z - mn.z) * ech.z),
        pivot: tr.getWorldPosition(),
        rot: tr.getWorldRotation()
      }
    }

    // 2. Un corps par pièce rigide. La tête reste sur son pivot, les autres sur leur centre.
    for (const def of PIECES) {
      const m = mesures[def.nom]
      const piece = this.creerPiece(def, m.visuel, def.liaison === "tenue" ? m.pivot : m.centre, m.rot, m.taille, m.pivot)
      this.pieces[def.nom] = piece
    }
    this.tete = this.pieces["Tete"]
    const mTete = mesures["Tete"]
    const hautMonde = mTete.visuel
      .getTransform()
      .getWorldTransform()
      .multiplyPoint(new vec3(0, (mTete.visuel.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).localAabbMax().y, 0))
    this.hautTringleLocal = this.tete.tr.getInvertedWorldTransform().multiplyPoint(hautMonde)

    // 3. Les contraintes, sur les pivots.
    for (const def of PIECES) {
      if (def.liaison === "tenue") continue
      this.creerArticulation(this.pieces[def.nom], this.pieces[def.parent])
    }

    // 3 bis. Mesures pour le contact avec le sol.
    this.mesurerPourLeSol(mesures)

    // 4. Points d'accroche des ficelles.
    this.creerAttache("mainD", "AvantBras_D", new vec3(0, -0.46, 0))
    this.creerAttache("mainG", "AvantBras_G", new vec3(0, -0.46, 0))
    this.creerAttache("genouD", "Cuisse_D", new vec3(0, -0.46, 0.3))
    this.creerAttache("genouG", "Cuisse_G", new vec3(0, -0.46, 0.3))

    // 5. Habits.
    this.monterHabits(mesures)

    // Le modèle d'origine a servi de patron : on le cache, le pantin affiche ses copies.
    this.modele.enabled = false

    this.cibleHaut = this.hautTringle()
    this.cibleRot = this.tete.tr.getWorldRotation()
  }

  /**
   * Copie d'une pièce du modèle, accrochée à un corps. Le modèle d'origine n'est pas touché
   * (il est caché) : retoucher la scène pendant que l'aperçu tourne ne casse pas le pantin.
   */
  private copier(source: SceneObject, parent: SceneObject, avecMaillage: boolean): SceneObject {
    const copie = global.scene.createSceneObject("Vue_" + source.name)
    copie.setParent(parent)
    copie.layer = source.layer
    const de = source.getTransform()
    const vers = copie.getTransform()
    vers.setWorldPosition(de.getWorldPosition())
    vers.setWorldRotation(de.getWorldRotation())
    vers.setWorldScale(de.getWorldScale())
    if (avecMaillage) {
      const origine = source.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
      const rmv = copie.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      rmv.mesh = origine.mesh
      rmv.mainMaterial = origine.mainMaterial
    }
    return copie
  }

  private trouver(depuis: SceneObject, nom: string): SceneObject {
    if (depuis.name === nom) return depuis
    const n = depuis.getChildrenCount()
    for (let i = 0; i < n; i++) {
      const r = this.trouver(depuis.getChild(i), nom)
      if (r) return r
    }
    return null
  }

  private creerPiece(def: DefPiece, visuel: SceneObject, position: vec3, rot: quat, taille: vec3, pivot: vec3): Piece {
    const objet = global.scene.createSceneObject("Corps_" + def.nom)
    objet.setParent(this.groupe)
    objet.layer = this.calque
    const tr = objet.getTransform()
    tr.setWorldPosition(position)
    tr.setWorldRotation(rot)
    tr.setWorldScale(new vec3(1, 1, 1))
    const vue = this.copier(visuel, objet, true)

    const dynamique = def.liaison !== "tenue"
    const corps = objet.createComponent("Physics.BodyComponent") as BodyComponent
    corps.fitVisual = false
    corps.dynamic = dynamique
    corps.filter = this.filtre
    corps.debugDrawEnabled = this.debugPhysique
    if (def.forme === "capsule") {
      const forme = Shape.createCapsuleShape()
      forme.axis = Axis.Y
      // Un peu plus fin que la pièce : les habits en tissu reposent dessus sans être repoussés.
      forme.radius = Math.max(0.3, Math.min(taille.x, taille.z) * 0.32)
      forme.length = Math.max(0.2, taille.y - 2 * forme.radius)
      corps.shape = forme
    } else if (def.forme === "sphere") {
      const forme = Shape.createSphereShape()
      forme.radius = Math.max(0.5, 7 * this.echelleModele)
      corps.shape = forme
    } else {
      const forme = Shape.createBoxShape()
      // Le torse : seulement le cœur en bois (sous les épaules), pour laisser la casaque pendre autour.
      const coeur = def.nom === "Torse"
      forme.size = coeur
        ? new vec3(taille.x * 0.55, taille.y * 0.62, taille.z * 0.42)
        : new vec3(Math.max(0.4, taille.x * 0.8), Math.max(0.4, taille.y * 0.92), Math.max(0.4, taille.z * 0.8))
      corps.shape = forme
    }
    if (dynamique) {
      corps.mass = def.masse
      corps.damping = this.amortissement * 0.4
      corps.angularDamping = this.amortissement
    }

    const piece = new Piece()
    piece.def = def
    piece.visuel = vue
    piece.objet = objet
    piece.tr = tr
    piece.corps = corps
    piece.dynamique = dynamique
    piece.taille = taille
    piece.pivotLocal = tr.getInvertedWorldTransform().multiplyPoint(pivot)
    return piece
  }

  private creerArticulation(enfant: Piece, parent: Piece) {
    const def = enfant.def
    const ancre = global.scene.createSceneObject("Pivot_" + def.nom)
    ancre.setParent(enfant.objet)
    const tr = ancre.getTransform()
    tr.setLocalPosition(enfant.pivotLocal)
    // L'axe d'une charnière est le Z local de l'objet qui porte la contrainte (mesuré dans l'aperçu).
    if (def.liaison === "charniere") {
      tr.setLocalRotation(
        def.axe === "z" ? quat.quatIdentity() : quat.angleAxis(Math.PI / 2, vec3.up())
      )
    } else {
      tr.setLocalRotation(quat.quatIdentity())
    }
    const cc = ancre.createComponent("Physics.ConstraintComponent") as ConstraintComponent
    cc.constraint = Physics.Constraint.create(
      def.liaison === "charniere" ? Physics.ConstraintType.Hinge : Physics.ConstraintType.Point
    )
    cc.target = parent.corps
    cc.linkedBodyCollisionEnabled = false
    cc.debugDrawEnabled = this.debugPhysique

    const a = new Articulation()
    a.enfant = enfant
    a.parent = parent
    a.contrainte = cc
    a.pivotDansParent = parent.tr.getInvertedWorldTransform().multiplyPoint(enfant.tr.getWorldTransform().multiplyPoint(enfant.pivotLocal))
    // Côté : positif = vers l'extérieur. Autour de +Z, le bas de la pièce part vers +X (la gauche).
    let zMin = def.cote[0]
    let zMax = def.cote[1]
    if (def.flanc < 0) {
      zMin = -def.cote[1]
      zMax = -def.cote[0]
    }
    const libre = 10
    if (def.liaison === "charniere") {
      // La contrainte bloque déjà les deux autres axes : on ne borne que l'axe de la charnière.
      a.min = def.axe === "z" ? new vec3(-libre, -libre, zMin) : new vec3(def.avant[0], -libre, -libre)
      a.max = def.axe === "z" ? new vec3(libre, libre, zMax) : new vec3(def.avant[1], libre, libre)
    } else {
      a.min = new vec3(def.avant[0], -def.vrille, zMin)
      a.max = new vec3(def.avant[1], def.vrille, zMax)
    }
    this.articulations.push(a)
  }

  private creerAttache(nom: string, nomPiece: string, relatif: vec3) {
    const piece = this.pieces[nomPiece]
    const a = new Attache()
    a.nom = nom
    a.piece = piece
    a.local = new vec3(relatif.x * piece.taille.x, relatif.y * piece.taille.y, relatif.z * piece.taille.z)
    const monde = piece.tr.getWorldTransform().multiplyPoint(a.local)
    a.reposDepuisTringle = this.tete.tr
      .getWorldRotation()
      .invert()
      .multiplyVec3(monde.sub(this.hautTringle()))
    this.attaches[nom] = a
  }

  // ---------------------------------------------------------------- Habits

  private monterHabits(mesures: {[nom: string]: {visuel: SceneObject; centre: vec3; taille: vec3; pivot: vec3; rot: quat}}) {
    let mode = this.habits
    if (mode === HABITS_AUTO || mode === HABITS_TISSU) {
      let ok = true
      for (const def of HABITS) {
        if (!this.monterTissu(mesures[def.nom].visuel)) {
          ok = false
          break
        }
      }
      if (ok) {
        this.modeHabits = HABITS_TISSU
        return
      }
      print("PantinToone : tissu indisponible sur cet appareil, habits en volets articulés.")
      mode = HABITS_VOLETS
    }
    if (mode === HABITS_VOLETS) {
      for (const def of HABITS) {
        const m = mesures[def.nom]
        const piece = this.creerPiece(def, m.visuel, m.centre, m.rot, m.taille, m.pivot)
        piece.corps.angularDamping = Math.min(1, this.amortissement + 0.35)
        this.pieces[def.nom] = piece
        this.creerArticulation(piece, this.pieces[def.parent])
      }
      this.modeHabits = HABITS_VOLETS
      return
    }
    if (mode === HABITS_GUIDES) {
      this.monterHabitsGuides(mesures)
      this.modeHabits = HABITS_GUIDES
      return
    }
    // Figés : les habits suivent le torse sans bouger.
    for (const def of HABITS) {
      this.copier(mesures[def.nom].visuel, this.pieces["Torse"].objet, true)
    }
    this.modeHabits = HABITS_FIGES
  }

  /** Point d'articulation d'une pièce, en monde. */
  private pivotMonde(p: Piece): vec3 {
    return p.tr.getWorldTransform().multiplyPoint(p.pivotLocal)
  }

  /** Direction a → b dans le repère du torse (unitaire). */
  private dirDansTorse(a: vec3, b: vec3): vec3 {
    const inv = this.pieces["Torse"].tr.getWorldRotation().invert()
    const d = inv.multiplyVec3(b.sub(a))
    return d.length > 1e-6 ? d.normalize() : new vec3(0, -1, 0)
  }

  private monterHabitsGuides(mesures: {[nom: string]: {visuel: SceneObject; centre: vec3; taille: vec3; pivot: vec3; rot: quat}}) {
    const torse = this.pieces["Torse"]
    const invTorse = torse.tr.getInvertedWorldTransform()
    // Le devant : du pan arrière vers le pan avant, à plat.
    const versAvant = invTorse.multiplyPoint(mesures["Pan_avant"].centre).sub(invTorse.multiplyPoint(mesures["Pan_arriere"].centre))
    const plat = new vec3(versAvant.x, 0, versAvant.z)
    if (plat.length > 1e-4) this.devantLocal = plat.normalize()

    for (const def of HABITS) {
      const m = mesures[def.nom]
      const pivot = global.scene.createSceneObject("Guide_" + def.nom)
      pivot.setParent(torse.objet)
      const tr = pivot.getTransform()
      tr.setWorldPosition(m.pivot)
      tr.setWorldRotation(m.rot)
      tr.setWorldScale(new vec3(1, 1, 1))
      this.copier(m.visuel, pivot, true)

      const pan = new PanGuide()
      pan.tr = tr
      pan.reposLocal = tr.getLocalRotation()
      pan.basLocal = this.dirDansTorse(m.pivot, m.centre)
      if (def.nom === "Aileron_D" || def.nom === "Aileron_G") {
        const cote = def.nom === "Aileron_D" ? "_D" : "_G"
        pan.bras = this.pieces["Bras" + cote]
        pan.avantBras = this.pieces["AvantBras" + cote]
        pan.brasReposLocal = this.dirDansTorse(this.pivotMonde(pan.bras), this.pivotMonde(pan.avantBras))
        // L'extérieur : de l'axe du torse vers l'épaule, à plat, sans la composante avant.
        const epaule = invTorse.multiplyPoint(m.pivot)
        let dehors = new vec3(epaule.x, 0, epaule.z)
        dehors = dehors.sub(this.devantLocal.uniformScale(dehors.dot(this.devantLocal)))
        pan.dehors = dehors.length > 1e-4 ? dehors.normalize() : new vec3(def.flanc, 0, 0)
        pan.angleMax = 1.0
      } else {
        pan.sens = def.nom === "Pan_avant" ? 1 : -1
        for (const c of ["_D", "_G"]) {
          const cuisse = this.pieces["Cuisse" + c]
          const tibia = this.pieces["Tibia" + c]
          pan.cuisses.push({cuisse: cuisse, tibia: tibia, repos: this.dirDansTorse(this.pivotMonde(cuisse), this.pivotMonde(tibia))})
        }
        pan.angleMax = 1.0
      }
      this.pansGuides.push(pan)
    }
  }

  /**
   * Pose des pans guidés, après la physique et les butées. Chaque pan vise une direction
   * (repos + poids + bras ou cuisses), puis la rejoint par un ressort amorti : il balance un peu
   * quand le pantin bouge, sans jamais dépasser ses limites.
   */
  private guiderHabits() {
    if (this.pansGuides.length === 0) return
    const dt = Math.min(Math.max(getDeltaTime(), 1 / 240), 1 / 20)
    const rotT = this.pieces["Torse"].tr.getWorldRotation()
    const invT = rotT.invert()
    const basMonde = invT.multiplyVec3(new vec3(0, -1, 0))
    const melange = (a: vec3, b: vec3, t: number) => a.uniformScale(1 - t).add(b.uniformScale(t)).normalize()
    const borne = (repos: vec3, d: vec3, max: number) => {
      const angle = Math.acos(Math.max(-1, Math.min(1, repos.dot(d))))
      if (angle <= max) return d
      return melange(repos, d, max / angle)
    }

    for (const pan of this.pansGuides) {
      let cible = pan.basLocal
      if (pan.bras) {
        // L'aileron enveloppe le haut du bras : il suit son mouvement, avec un peu de retard
        // et de poids, pour que le bras ne sorte jamais de sa manche au-dessus du coude.
        const maintenant = this.dirDansTorse(this.pivotMonde(pan.bras), this.pivotMonde(pan.avantBras))
        const suivi = quat.rotationFromTo(pan.brasReposLocal, maintenant).multiplyVec3(pan.basLocal)
        cible = melange(cible, suivi, 0.85)
        cible = melange(cible, basMonde, 0.2)
        // Pas d'ailes : vers l'extérieur, le pan ne s'écarte jamais plus de ~15° de sa position de repos
        // (le tissu retombe sur le bras au lieu de se tendre à l'horizontale).
        const exces = cible.dot(pan.dehors) - (pan.basLocal.dot(pan.dehors) + 0.25)
        if (exces > 0) cible = cible.sub(pan.dehors.uniformScale(exces)).normalize()
      } else {
        cible = melange(cible, basMonde, 0.5)
        // Les cuisses poussent le pan seulement quand elles bougent vers lui : un genou qui monte
        // soulève le pan avant, une jambe tendue vers l'arrière soulève le pan arrière. Au repos : rien.
        let poussee = 0
        for (const j of pan.cuisses) {
          const cuisse = this.dirDansTorse(this.pivotMonde(j.cuisse), this.pivotMonde(j.tibia))
          poussee = Math.max(poussee, (cuisse.dot(this.devantLocal) - j.repos.dot(this.devantLocal)) * pan.sens)
        }
        if (poussee > 0) cible = cible.add(this.devantLocal.uniformScale(pan.sens * poussee)).normalize()
      }
      cible = borne(pan.basLocal, cible, pan.angleMax)

      // Ressort en monde : le pan traîne un peu derrière le corps qui bouge, puis se recale.
      const cibleMonde = rotT.multiplyVec3(cible)
      if (pan.dir === null || this.sauter) {
        pan.dir = cibleMonde
        pan.vit = vec3.zero()
      } else {
        const raideur = 160
        const freinage = 2 * Math.sqrt(raideur) * 0.7
        const acc = cibleMonde.sub(pan.dir).uniformScale(raideur).sub(pan.vit.uniformScale(freinage))
        pan.vit = pan.vit.add(acc.uniformScale(dt))
        pan.dir = pan.dir.add(pan.vit.uniformScale(dt)).normalize()
        // Jamais plus de 25° de retard sur la cible : même un geste brusque ne l'envoie pas en l'air.
        pan.dir = borne(cibleMonde, pan.dir, 0.45)
      }
      const local = borne(pan.basLocal, invT.multiplyVec3(pan.dir).normalize(), pan.angleMax)
      pan.tr.setLocalRotation(quat.rotationFromTo(pan.basLocal, local).multiply(pan.reposLocal))
    }
  }

  private monterTissu(source: SceneObject): boolean {
    const rmv = source.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
    const visuel = this.copier(source, this.pieces["Torse"].objet, false)
    const tissu = visuel.createComponent("Component.ClothVisual") as ClothVisual
    if (!tissu.isHardwareSupported()) {
      visuel.destroy()
      for (const t of this.tissus) t.getSceneObject().destroy()
      this.tissus = []
      return false
    }
    tissu.mesh = rmv.mesh
    tissu.mainMaterial = rmv.mainMaterial
    this.reglerTissu(tissu)
    tissu.updateNormalsEnabled = true
    tissu.repulsionEnabled = true
    tissu.repulsionOffset = 0.004
    tissu.repulsionStiffness = 1
    tissu.repulsionFriction = 0.6
    const corpsCollision = ["Torse", "Cuisse_D", "Cuisse_G", "Bras_D", "Bras_G", "AvantBras_D", "AvantBras_G"]
    tissu.onInitialized = (c: ClothVisual) => {
      // Sommets noirs (1er rang) et gris (2e rang) = accrochés : ils suivent l'objet,
      // donc le torse. Avec le seul rang noir, le bord du haut pivotait et la cape
      // se retournait.
      const masque = new vec4b(true, true, true, false)
      for (const couleur of [new vec4(0, 0, 0, 1), new vec4(0.65, 0.65, 0.65, 1)]) {
        for (const i of c.getPointIndicesByColor(couleur, masque)) c.setVertexBinding(i, visuel)
      }
      this.reglerTissu(c)
      for (const nom of corpsCollision) {
        c.addCollider(this.pieces[nom].corps)
      }
      if (this.solTissu) c.addCollider(this.solTissu.getComponent("Physics.ColliderComponent") as ColliderComponent)
      c.resetSimulation()
    }
    this.tissus.push(tissu)
    return true
  }

  /**
   * Réglages du tissu. Posés avant et après l'initialisation pour être sûrs qu'ils
   * tiennent. Le tissu est simulé en cm du monde : la gravité se donne telle quelle
   * (l'ancienne division par l'échelle la rendait 50 fois trop faible : la cape volait).
   */
  private reglerTissu(c: ClothVisual) {
    c.gravity = new vec3(0, -this.graviteTissu, 0)
    c.mass = this.tissuMasse
    c.stretchStiffness = this.tissuRaideurEtirement
    c.bendStiffness = this.tissuRaideurFlexion
    c.friction = this.tissuFrottement
    // Au moins 20 passes : en dessous, la cape s'allonge dès que le pantin saute.
    c.iterationsPerStep = Math.max(20, Math.round(this.tissuIterations))
    // Plafond d'accélération : la cape suit le corps et se déforme quand les bras la poussent,
    // mais ne peut plus être projetée en l'air par un choc ou un saut.
    c.maxAcceleration = Math.max(100, this.tissuAccelMax)
    // Le contact avec les bras freine le tissu au lieu de le faire rebondir.
    c.repulsionFriction = 0.6
  }

  // ---------------------------------------------------------------- Boucle

  private surMiseAJour() {
    const dt = Math.min(getDeltaTime(), 1 / 30)
    if (dt <= 0) return
    this.suivreTringle()
    this.freinerAuxButees()
  }

  private suivreTringle() {
    if (!this.cibleHaut) return
    const trT = this.tete.tr
    let position = this.cibleHaut.sub(this.cibleRot.multiplyVec3(this.hautTringleLocal))
    if (this.sol !== null && position.y < this.sol + this.gardeAssise) {
      // La surface arrête le pantin : il reste assis dessus même si la main descend encore.
      position = new vec3(position.x, this.sol + this.gardeAssise, position.z)
    }
    const avant = trT.getWorldPosition()
    if (this.sauter || position.distance(avant) > 40) {
      for (const j of this.jambes) j.pose = false
      // Première pose, ou saut trop grand (main retrouvée ailleurs) : tout le pantin suit d'un bloc,
      // position et orientation.
      this.sauter = false
      const delta = this.cibleRot.multiply(trT.getWorldRotation().invert())
      for (const nom in this.pieces) {
        const p = this.pieces[nom]
        if (!p.dynamique) continue
        p.tr.setWorldPosition(position.add(delta.multiplyVec3(p.tr.getWorldPosition().sub(avant))))
        p.tr.setWorldRotation(delta.multiply(p.tr.getWorldRotation()))
        p.corps.velocity = vec3.zero()
        p.corps.angularVelocity = vec3.zero()
      }
      for (const t of this.tissus) t.resetSimulation()
    }
    trT.setWorldPosition(position)
    trT.setWorldRotation(this.cibleRot)
  }

  /** Écart d'orientation entre deux pièces, en vecteur de rotation (rad) dans le repère du parent. */
  private ecart(qP: quat, qC: quat): vec3 {
    // Au repos toutes les pièces ont la même orientation : l'écart est qP⁻¹·qC.
    const d = qP.invert().multiply(qC)
    let w = d.w
    let v = new vec3(d.x, d.y, d.z)
    if (w < 0) {
      w = -w
      v = v.uniformScale(-1)
    }
    const s = v.length
    if (s < 1e-6) return vec3.zero()
    return v.uniformScale((2 * Math.atan2(s, w)) / s)
  }

  /**
   * Butées, partie douce (avant la physique) : quand une pièce dépasse l'angle permis,
   * on ramène sa vitesse de rotation vers l'intérieur de la plage.
   */
  private freinerAuxButees() {
    const k = this.raideurButee
    for (const a of this.articulations) {
      const qP = a.parent.tr.getWorldRotation()
      const rv = this.ecart(qP, a.enfant.tr.getWorldRotation())
      const ex = rv.x - Math.min(Math.max(rv.x, a.min.x), a.max.x)
      const ey = rv.y - Math.min(Math.max(rv.y, a.min.y), a.max.y)
      const ez = rv.z - Math.min(Math.max(rv.z, a.min.z), a.max.z)
      if (ex === 0 && ey === 0 && ez === 0) continue

      const wC = a.enfant.corps.angularVelocity
      const wP = a.parent.dynamique ? a.parent.corps.angularVelocity : vec3.zero()
      const rel = qP.invert().multiplyVec3(wC.sub(wP))
      const corr = new vec3(this.corriger(ex, rel.x, k), this.corriger(ey, rel.y, k), this.corriger(ez, rel.z, k))
      if (corr.x === 0 && corr.y === 0 && corr.z === 0) continue
      a.enfant.corps.angularVelocity = wC.add(qP.multiplyVec3(corr))
    }
  }

  /** Correction de vitesse sur un axe : `exces` est le dépassement (rad), `vitesse` la vitesse relative. */
  private corriger(exces: number, vitesse: number, k: number): number {
    if (exces === 0) return 0
    const cible = Math.max(-8, Math.min(8, -exces * k))
    if (exces > 0) return vitesse > cible ? cible - vitesse : 0
    return vitesse < cible ? cible - vitesse : 0
  }

  /**
   * Butées, partie dure (après la physique, avant l'affichage) : toute pièce qui a dépassé
   * sa butée est ramenée dessus, en tournant autour de son pivot avec les pièces qu'elle porte.
   * Ce qui s'affiche ne dépasse donc jamais les angles de la fiche, quelle que soit la cadence.
   */
  private borner() {
    // Jointures : une pièce tirée fort par une ficelle peut s'écarter de son parent (la
    // contrainte cède). On la remet sur son pivot, avec les pièces qu'elle porte : l'avant-bras
    // reste au coude, le bras à l'épaule. Parents d'abord (ordre de la fiche).
    for (const a of this.articulations) {
      const cible = a.parent.tr.getWorldTransform().multiplyPoint(a.pivotDansParent)
      const ici = a.enfant.tr.getWorldTransform().multiplyPoint(a.enfant.pivotLocal)
      const ecart = cible.sub(ici)
      if (ecart.length < 0.05) continue
      a.enfant.tr.setWorldPosition(a.enfant.tr.getWorldPosition().add(ecart))
      for (const d of this.descendantsDe(a.enfant)) d.tr.setWorldPosition(d.tr.getWorldPosition().add(ecart))
    }

    const marge = 0.02
    for (const a of this.articulations) {
      const qP = a.parent.tr.getWorldRotation()
      const trC = a.enfant.tr
      const qC = trC.getWorldRotation()
      const rv = this.ecart(qP, qC)
      const bx = Math.min(Math.max(rv.x, a.min.x - marge), a.max.x + marge)
      const by = Math.min(Math.max(rv.y, a.min.y - marge), a.max.y + marge)
      const bz = Math.min(Math.max(rv.z, a.min.z - marge), a.max.z + marge)
      if (bx === rv.x && by === rv.y && bz === rv.z) continue

      const borne = new vec3(bx, by, bz)
      const angle = borne.length
      const qRel = angle > 1e-6 ? quat.angleAxis(angle, borne.uniformScale(1 / angle)) : quat.quatIdentity()
      const delta = qP.multiply(qRel).multiply(qC.invert()) // rotation à appliquer, dans le monde
      const pivot = trC.getWorldTransform().multiplyPoint(a.enfant.pivotLocal)
      this.tournerAutour(a.enfant, pivot, delta)
      for (const d of this.descendantsDe(a.enfant)) this.tournerAutour(d, pivot, delta)

      // Vitesse : on enlève ce qui pousse encore vers l'extérieur de la plage.
      const corps = a.enfant.corps
      const wC = corps.angularVelocity
      const wP = a.parent.dynamique ? a.parent.corps.angularVelocity : vec3.zero()
      const rel = qP.invert().multiplyVec3(wC.sub(wP))
      const corr = new vec3(this.arreter(rv.x - bx, rel.x), this.arreter(rv.y - by, rel.y), this.arreter(rv.z - bz, rel.z))
      if (corr.x === 0 && corr.y === 0 && corr.z === 0) continue
      const wNouveau = wC.add(qP.multiplyVec3(corr))
      const r = trC.getWorldPosition().sub(pivot)
      const vPivot = corps.velocity.sub(wC.cross(r))
      corps.angularVelocity = wNouveau
      corps.velocity = vPivot.add(wNouveau.cross(r))
    }
  }

  private arreter(exces: number, vitesse: number): number {
    if (exces > 0 && vitesse > 0) return -vitesse
    if (exces < 0 && vitesse < 0) return -vitesse
    return 0
  }

  private tournerAutour(p: Piece, pivot: vec3, delta: quat) {
    const position = p.tr.getWorldPosition()
    p.tr.setWorldPosition(pivot.add(delta.multiplyVec3(position.sub(pivot))))
    p.tr.setWorldRotation(delta.multiply(p.tr.getWorldRotation()))
  }

  /** Les pièces portées par une pièce (toute la chaîne en dessous). */
  private descendantsDe(p: Piece): Piece[] {
    let liste = this.descendants[p.def.nom]
    if (liste) return liste
    liste = []
    for (const nom in this.pieces) {
      let parent = this.pieces[nom].def.parent
      while (parent) {
        if (parent === p.def.nom) {
          liste.push(this.pieces[nom])
          break
        }
        parent = this.pieces[parent] ? this.pieces[parent].def.parent : null
      }
    }
    this.descendants[p.def.nom] = liste
    return liste
  }

  // ---------------------------------------------------------------- Sol

  /**
   * Mesures faites une fois, pantin au repos : longueurs des jambes, semelles, bouts des bras,
   * hauteur debout et hauteur assise. Toutes les pièces ont alors la même orientation
   * (X = gauche, Y = haut, Z = devant) et leur corps est centré sur leur boîte englobante.
   */
  private mesurerPourLeSol(mesures: {[nom: string]: {visuel: SceneObject; centre: vec3; taille: vec3; pivot: vec3; rot: quat}}) {
    const haut = this.getSceneObject().getTransform().up
    const torse = this.pieces["Torse"]
    const basTorse = torse.tr.getWorldTransform().multiplyPoint(new vec3(0, -torse.taille.y / 2, 0))
    let teteHanche = 0
    let hancheBasTorse = 0
    let debout = 0
    for (const c of ["D", "G"]) {
      const j = new Jambe()
      j.cuisse = this.pieces["Cuisse_" + c]
      j.tibia = this.pieces["Tibia_" + c]
      const hanche = mesures["Cuisse_" + c].pivot
      j.genouDansCuisse = j.cuisse.tr.getInvertedWorldTransform().multiplyPoint(mesures["Tibia_" + c].pivot)
      const versGenou = j.genouDansCuisse.sub(j.cuisse.pivotLocal)
      j.l1 = versGenou.length
      j.dirCuisse = versGenou.uniformScale(1 / j.l1)
      const t = j.tibia
      j.semelleLocal = new vec3(t.pivotLocal.x, -t.taille.y / 2, t.pivotLocal.z)
      j.pointeLocal = new vec3(t.pivotLocal.x, -t.taille.y / 2, t.taille.z / 2)
      // Le talon et les coins de la botte, pour qu'aucun bout ne passe sous la surface.
      const bx = t.taille.x / 2
      const by = -t.taille.y / 2
      const bz = t.taille.z / 2
      j.dessousLocal = [
        j.semelleLocal,
        j.pointeLocal,
        new vec3(t.pivotLocal.x, by, -bz),
        new vec3(bx, by, bz),
        new vec3(-bx, by, bz),
        new vec3(bx, by, -bz),
        new vec3(-bx, by, -bz)
      ]
      const versSemelle = j.semelleLocal.sub(t.pivotLocal)
      j.l2 = versSemelle.length
      j.dirTibia = versSemelle.uniformScale(1 / j.l2)
      // Genou plié au plus à 2,1 rad (un peu sous la butée de 2,2).
      j.dMin = Math.sqrt(j.l1 * j.l1 + j.l2 * j.l2 + 2 * j.l1 * j.l2 * Math.cos(2.1))
      this.jambes.push(j)

      teteHanche += this.tete.tr.getWorldPosition().sub(hanche).dot(haut) / 2
      hancheBasTorse = Math.max(hancheBasTorse, hanche.sub(basTorse).dot(haut))
      debout += this.hautTringle().sub(t.tr.getWorldTransform().multiplyPoint(j.semelleLocal)).dot(haut) / 2

      const b = new BoutDeBras()
      b.piece = this.pieces["AvantBras_" + c]
      b.parent = this.pieces["Bras_" + c]
      b.boutLocal = new vec3(b.piece.pivotLocal.x, -b.piece.taille.y / 2, b.piece.pivotLocal.z)
      this.boutsDeBras.push(b)
    }
    this.debout = debout
    // Assis : le bas de la culotte (ou le dessous des cuisses) touche la surface.
    this.gardeAssise = teteHanche + Math.max(0.35 * this.jambes[0].l1, hancheBasTorse + 0.3)

    // Une dalle sous le pantin, pour que les habits en tissu se posent aussi sur la surface.
    // Elle est dans le calque du pantin : les corps rigides l'ignorent (leur contact est géré ici).
    this.solTissu = global.scene.createSceneObject("Sol_tissu")
    this.solTissu.setParent(this.groupe)
    this.solTissu.layer = this.calque
    this.solTissu.getTransform().setWorldScale(new vec3(1, 1, 1))
    this.solTissu.getTransform().setWorldPosition(new vec3(0, -100000, 0))
    const dalle = this.solTissu.createComponent("Physics.ColliderComponent") as ColliderComponent
    const forme = Shape.createBoxShape()
    forme.size = new vec3(300, 20, 300)
    dalle.shape = forme
    dalle.fitVisual = false
    dalle.debugDrawEnabled = this.debugPhysique
  }

  /**
   * Contact avec la surface (après la physique et les butées, avant l'affichage).
   * Un pied qui arrive sur la surface s'y pose et y reste : la jambe plie entre la hanche et le
   * pied (le genou part vers l'avant). Le pied se décolle quand la ficelle ou la tringle le lève,
   * et il glisse quand la jambe est trop tendue ou trop pliée.
   */
  private poserAuSol() {
    if (this.sol === null) return
    const sol = this.sol
    const rot = this.tete.tr.getWorldRotation()
    const teteMonde = this.tete.tr.getWorldPosition()
    this.solTissu.getTransform().setWorldPosition(new vec3(teteMonde.x, sol - 10, teteMonde.z))

    let av = rot.multiplyVec3(new vec3(0, 0, 1))
    av = new vec3(av.x, 0, av.z)
    av = av.length > 1e-4 ? av.normalize() : new vec3(0, 0, 1)
    const cote = new vec3(av.z, 0, -av.x) // la gauche du pantin
    const torse = this.pieces["Torse"]
    const decolle = 0.004 * this.hauteurCm
    const dt = Math.min(getDeltaTime(), 1 / 30)

    for (const j of this.jambes) {
      const hanche = j.cuisse.tr.getWorldTransform().multiplyPoint(j.cuisse.pivotLocal)
      const mTibia = j.tibia.tr.getWorldTransform()
      const pied = mTibia.multiplyPoint(j.semelleLocal)
      const bas = this.plusBas(mTibia, j.dessousLocal)
      const dMax = (j.l1 + j.l2) * 0.998
      let h = hanche.y - sol
      if (!j.pose) {
        if (bas >= sol) continue
        if (h >= dMax) {
          // Trop haut pour se poser : le pied frôle la surface, il ne passe pas dessous.
          this.releverAuDessus(j.tibia, j.cuisse, j.dessousLocal)
          continue
        }
        j.pose = true
        j.ancre = new vec3(pied.x, sol, pied.z)
      } else if (bas > sol + decolle) {
        j.pose = false
        continue
      }
      if (h >= dMax) {
        j.pose = false
        this.releverAuDessus(j.tibia, j.cuisse, j.dessousLocal)
        continue
      }
      h = Math.max(h, 0.2)

      // Où est le pied par rapport à la hanche : vers l'avant (oz) et vers la gauche (ox).
      const ecartPied = new vec3(j.ancre.x - hanche.x, 0, j.ancre.z - hanche.z)
      const large = 0.22 * (j.l1 + j.l2)
      let ox = Math.min(Math.max(ecartPied.dot(cote), -large), large)
      let oz = Math.max(ecartPied.dot(av), -0.45 * (j.l1 + j.l2))
      // Plus la hanche descend, plus les pieds partent vers l'avant : accroupi, puis assis.
      const dVoulu = h >= j.dMin ? j.dMin : dMax + (j.dMin - dMax) * (h / j.dMin)
      if (h * h + ox * ox + oz * oz < dVoulu * dVoulu) {
        oz = Math.sqrt(Math.max(0, dVoulu * dVoulu - h * h - ox * ox))
      }
      // Le pied est raide (pas de cheville) : il n'est à plat que si le tibia est d'aplomb.
      // Il glisse donc vers l'avant quand la hanche descend, comme pour s'asseoir sur une chaise.
      const dh = h - j.l2
      const ozPlat = Math.sqrt(Math.max(0, j.l1 * j.l1 - dh * dh - ox * ox))
      if (oz < ozPlat) oz = Math.min(ozPlat, oz + 1.3 * this.hauteurCm * dt)
      const r = Math.sqrt(ox * ox + oz * oz)
      const rMax = Math.sqrt(Math.max(0, dMax * dMax - h * h))
      if (r > rMax && r > 1e-4) {
        // Jambe tendue à fond : le pied est traîné.
        ox *= rMax / r
        oz *= rMax / r
      }
      const cible = new vec3(hanche.x + cote.x * ox + av.x * oz, sol, hanche.z + cote.z * ox + av.z * oz)
      j.ancre = cible
      this.plierJambe(j, hanche, cible, av)
      // Si un bout de la botte (pointe, talon, coin) passe quand même sous la surface, le pied se
      // soulève d'autant : la surface reste dure, même accroupi.
      let leve = 0
      for (let essai = 0; essai < 3; essai++) {
        const dessous = this.plusBas(j.tibia.tr.getWorldTransform(), j.dessousLocal)
        if (dessous >= sol - 0.05) break
        leve += sol - dessous
        this.plierJambe(j, hanche, new vec3(cible.x, sol + leve, cible.z), av)
      }
      // La jambe posée suit la hanche, sans vitesse propre : elle ne tombe pas à travers la surface.
      const vHanche = torse.corps.velocity.add(torse.corps.angularVelocity.cross(hanche.sub(torse.tr.getWorldPosition())))
      j.cuisse.corps.velocity = vHanche
      j.cuisse.corps.angularVelocity = vec3.zero()
      j.tibia.corps.velocity = vHanche
      j.tibia.corps.angularVelocity = vec3.zero()
    }

    // Les mains : l'avant-bras plie au coude pour rester au-dessus de la surface.
    for (const b of this.boutsDeBras) this.releverAuDessus(b.piece, b.parent, [b.boutLocal])
  }

  /**
   * Tourne une pièce autour de son pivot (axe X de `axeDe`, l'axe de la charnière) pour que ses
   * points `bouts` ne passent pas sous la surface. Sa vitesse devient celle de son parent.
   */
  private releverAuDessus(p: Piece, axeDe: Piece, bouts: vec3[]) {
    const sol = this.sol
    for (let essai = 0; essai < 2; essai++) {
      const m = p.tr.getWorldTransform()
      const pivot = m.multiplyPoint(p.pivotLocal)
      let bas: vec3 = null
      for (const b of bouts) {
        const w = m.multiplyPoint(b)
        if (!bas || w.y < bas.y) bas = w
      }
      if (bas.y >= sol) return
      const axe = axeDe.tr.getWorldRotation().multiplyVec3(new vec3(1, 0, 0))
      const v = bas.sub(pivot)
      const lelong = axe.uniformScale(v.dot(axe))
      const travers = v.sub(lelong)
      const ca = travers.y
      const cb = axe.cross(travers).y
      const amplitude = Math.sqrt(ca * ca + cb * cb)
      if (amplitude < 1e-4) return
      const base = Math.atan2(cb, ca)
      const ouverture = Math.acos(Math.min(1, Math.max(-1, (sol + 0.02 - pivot.y - lelong.y) / amplitude)))
      const a1 = this.replier(base + ouverture)
      const a2 = this.replier(base - ouverture)
      this.tournerAutour(p, pivot, quat.angleAxis(Math.abs(a1) < Math.abs(a2) ? a1 : a2, axe))
      const parent = axeDe
      p.corps.velocity = parent.corps.velocity.add(parent.corps.angularVelocity.cross(pivot.sub(parent.tr.getWorldPosition())))
      p.corps.angularVelocity = parent.corps.angularVelocity
    }
  }

  /** Hauteur (y monde) du plus bas des points `locaux` d'une pièce. */
  private plusBas(m: mat4, locaux: vec3[]): number {
    let y = Infinity
    for (const p of locaux) y = Math.min(y, m.multiplyPoint(p).y)
    return y
  }

  private replier(angle: number): number {
    while (angle > Math.PI) angle -= 2 * Math.PI
    while (angle < -Math.PI) angle += 2 * Math.PI
    return angle
  }

  /** Place la cuisse et le tibia pour que la semelle soit sur `pied`, genou vers l'avant. */
  private plierJambe(j: Jambe, hanche: vec3, pied: vec3, av: vec3) {
    const versPied = pied.sub(hanche)
    const d = Math.min(Math.max(versPied.length, Math.abs(j.l1 - j.l2) + 0.05), (j.l1 + j.l2) * 0.999)
    const le = versPied.length > 1e-4 ? versPied.normalize() : new vec3(0, -1, 0)
    let perp = av.sub(le.uniformScale(av.dot(le)))
    if (perp.length < 1e-3) perp = new vec3(0, 1, 0).sub(le.uniformScale(le.y)) // jambe à plat vers l'avant : genou vers le haut
    perp = perp.normalize()
    const a = (j.l1 * j.l1 - j.l2 * j.l2 + d * d) / (2 * d)
    const hGenou = Math.sqrt(Math.max(0, j.l1 * j.l1 - a * a))
    const genou = hanche.add(le.uniformScale(a)).add(perp.uniformScale(hGenou))
    const u = genou.sub(hanche).normalize()
    const axe = perp.cross(le).normalize() // axe du genou : la gauche du pantin

    // Cuisse : son axe vers le genou, son X local sur l'axe du genou.
    const qAvant = j.cuisse.tr.getWorldRotation()
    let qC = quat.rotationFromTo(qAvant.multiplyVec3(j.dirCuisse), u).multiply(qAvant)
    let x = qC.multiplyVec3(new vec3(1, 0, 0))
    x = x.sub(u.uniformScale(x.dot(u)))
    if (x.length > 1e-4) qC = quat.rotationFromTo(x.normalize(), axe).multiply(qC)
    qC.normalize()
    j.cuisse.tr.setWorldRotation(qC)
    j.cuisse.tr.setWorldPosition(hanche.sub(qC.multiplyVec3(j.cuisse.pivotLocal)))

    // Tibia : même orientation que la cuisse, tourné autour de l'axe du genou.
    const genou2 = hanche.add(qC.multiplyVec3(j.genouDansCuisse.sub(j.cuisse.pivotLocal)))
    const droit = qC.multiplyVec3(j.dirTibia)
    const versSemelle = pied.sub(genou2)
    const v = versSemelle.length > 1e-4 ? versSemelle.normalize() : droit
    const pli = Math.min(Math.max(Math.atan2(axe.dot(droit.cross(v)), droit.dot(v)), -0.05), 2.2)
    const qT = quat.angleAxis(pli, axe).multiply(qC)
    qT.normalize()
    j.tibia.tr.setWorldRotation(qT)
    j.tibia.tr.setWorldPosition(genou2.sub(qT.multiplyVec3(j.tibia.pivotLocal)))
  }
}
