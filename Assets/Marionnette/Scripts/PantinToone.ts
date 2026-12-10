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
 * Les 4 pièces d'habits sont simulées en tissu (accrochées par la couleur de
 * sommet noire) ou, si le tissu n'est pas disponible, en volets articulés.
 *
 * Repère du modèle : +X = gauche de la marionnette (_G), +Y = haut, +Z = devant.
 */

const HAUTEUR_MODELE_CM = 85 // des pieds au chapeau, à l'échelle d'origine
const RAPPORT_TRINGLE = 110.28 / 85 // hauteur totale (avec la tringle) / hauteur de la marionnette

const HABITS_AUTO = 0
const HABITS_TISSU = 1
const HABITS_VOLETS = 2
const HABITS_FIGES = 3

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
  {nom: "Bras_D", parent: "Torse", masse: 0.12, liaison: "rotule", avant: [-0.9, 0.9], cote: [-0.06, 1.0], vrille: 0.15, flanc: -1, forme: "capsule"},
  {nom: "Bras_G", parent: "Torse", masse: 0.12, liaison: "rotule", avant: [-0.9, 0.9], cote: [-0.06, 1.0], vrille: 0.15, flanc: 1, forme: "capsule"},
  {nom: "AvantBras_D", parent: "Bras_D", masse: 0.1, liaison: "charniere", axe: "x", avant: [-1.3, 0.05], cote: [-0.3, 0.3], vrille: 0.3, flanc: -1, forme: "capsule"},
  {nom: "AvantBras_G", parent: "Bras_G", masse: 0.1, liaison: "charniere", axe: "x", avant: [-1.3, 0.05], cote: [-0.3, 0.3], vrille: 0.3, flanc: 1, forme: "capsule"},
  {nom: "Cuisse_D", parent: "Torse", masse: 0.25, liaison: "rotule", avant: [-0.8, 0.8], cote: [-0.18, 0.18], vrille: 0.1, flanc: -1, forme: "capsule"},
  {nom: "Cuisse_G", parent: "Torse", masse: 0.25, liaison: "rotule", avant: [-0.8, 0.8], cote: [-0.18, 0.18], vrille: 0.1, flanc: 1, forme: "capsule"},
  {nom: "Tibia_D", parent: "Cuisse_D", masse: 0.25, liaison: "charniere", axe: "x", avant: [-0.05, 1.2], cote: [-0.1, 0.1], vrille: 0.3, flanc: -1, forme: "capsule"},
  {nom: "Tibia_G", parent: "Cuisse_G", masse: 0.25, liaison: "charniere", axe: "x", avant: [-0.05, 1.2], cote: [-0.1, 0.1], vrille: 0.3, flanc: 1, forme: "capsule"}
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
      new ComboBoxItem("Figés", 3)
    ])
  )
  habits: number = 0

  @input
  @hint("Gravité du tissu en cm/s² (980 = réelle ; plus bas = tissu plus léger, plus flottant).")
  graviteTissu: number = 980

  @input
  tissuRaideurEtirement: number = 0.6

  @input
  tissuRaideurFlexion: number = 0.05

  @input
  tissuMasse: number = 1

  @input
  tissuFrottement: number = 0.1

  @input
  tissuIterations: number = 12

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
  private descendants: {[nom: string]: Piece[]} = {}
  private jamaisPose = true
  private sauter = false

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
    this.createEvent("LateUpdateEvent").bind(() => this.borner())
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
    // Figés : les habits suivent le torse sans bouger.
    for (const def of HABITS) {
      this.copier(mesures[def.nom].visuel, this.pieces["Torse"].objet, true)
    }
    this.modeHabits = HABITS_FIGES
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
    // Le tissu est simulé dans les unités du maillage (des mètres mis à l'échelle) :
    // on convertit la gravité voulue (cm/s²) dans ces unités.
    const echelleMonde = Math.max(visuel.getTransform().getWorldScale().y, 1e-3)
    tissu.gravity = new vec3(0, -this.graviteTissu / echelleMonde, 0)
    tissu.mass = this.tissuMasse
    tissu.stretchStiffness = this.tissuRaideurEtirement
    tissu.bendStiffness = this.tissuRaideurFlexion
    tissu.friction = this.tissuFrottement
    tissu.iterationsPerStep = this.tissuIterations
    tissu.updateNormalsEnabled = true
    tissu.repulsionEnabled = true
    tissu.repulsionOffset = 0.004
    tissu.repulsionStiffness = 1
    tissu.repulsionFriction = 0.1
    const corpsCollision = ["Torse", "Cuisse_D", "Cuisse_G", "Bras_D", "Bras_G", "AvantBras_D", "AvantBras_G"]
    tissu.onInitialized = (c: ClothVisual) => {
      // Sommets noirs = accrochés : ils suivent l'objet (donc le torse).
      const accroches = c.getPointIndicesByColor(new vec4(0, 0, 0, 1), new vec4b(true, true, true, false))
      for (const i of accroches) {
        c.setVertexBinding(i, visuel)
      }
      for (const nom of corpsCollision) {
        c.addCollider(this.pieces[nom].corps)
      }
      c.resetSimulation()
    }
    this.tissus.push(tissu)
    return true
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
    const position = this.cibleHaut.sub(this.cibleRot.multiplyVec3(this.hautTringleLocal))
    const avant = trT.getWorldPosition()
    if (this.sauter || position.distance(avant) > 40) {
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
}
