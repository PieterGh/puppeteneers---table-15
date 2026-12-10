/**
 * MainsMarionnettiste — pilote le pantin avec les mains.
 *
 * La tringle pend sous la paume d'une main. Quatre ficelles partent du bout des
 * doigts vers les deux mains et les deux genoux de la marionnette. Lever un
 * doigt tend sa ficelle et tire le membre ; une ficelle tire mais ne pousse pas.
 * Le mouvement du doigt par rapport à la paume est amplifié (réglage « amplification »).
 *
 * Réglage des ficelles : quand une main apparaît, on attend qu'elle reste immobile
 * une demi-seconde, puis chaque ficelle est réglée juste tendue.
 *
 * Deux schémas, au choix dans l'inspecteur :
 *  - « Deux mains » : chaque main tire son côté (index = main, majeur = genou).
 *  - « Tringle d'une main, 4 ficelles de l'autre » : un doigt par membre.
 *
 * Longueur des ficelles : par défaut elle se règle toute seule quand une main
 * apparaît (ses ficelles sont alors juste tendues, où que soit la main). Cacher
 * puis remontrer la main refait le réglage.
 *
 * Sol : sur les lunettes, la surface réelle sous la main (table ou sol) est cherchée
 * avec World Query ; le pantin s'y pose. Dans Lens Studio, un plan d'essai la remplace.
 *
 * Aucune animation automatique : seules les mains donnent le mouvement. Sans main,
 * le pantin reste là où il est (posé sur la surface au démarrage).
 */
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {Attache, PantinToone} from "./PantinToone"

const DOIGT_AUCUN = 0
const DOIGT_POUCE = 1
const DOIGT_INDEX = 2
const DOIGT_MAJEUR = 3
const DOIGT_ANNULAIRE = 4
const DOIGT_AURICULAIRE = 5

const SCHEMA_DEUX_MAINS = 0
const SCHEMA_UNE_MAIN = 1

const ORIENTATION_DE_DOS = 0
const ORIENTATION_FIXE = 2

const SOL_AUTO = 0
const SOL_ESSAI = 1
const SOL_AUCUN = 2

const SEGMENTS = 6

type NomMain = "left" | "right"

class Ficelle {
  nom: string
  /** La main (de l'utilisateur) qui tient cette ficelle. */
  main: NomMain
  doigt: number
  attache: Attache
  /** Longueur réglée sur la main réelle (égale à la longueur fixe tant que la main n'a pas été vue). */
  longueur: number
  /** Longueur calculée d'après l'écart réglé dans l'inspecteur. */
  longueurFixe: number
  /** Longueur utilisée à cette image (pour le dessin). */
  longueurUtile: number
  segments: Transform[] = []
  objets: SceneObject[] = []
  /** Position lissée du bout du doigt, ou null si le doigt n'est pas suivi. */
  bout: vec3 = null
  /** Paume de la même main, lissée pareil. */
  paume: vec3 = null
  /** Hauteur du doigt au-dessus de la paume au moment du réglage. */
  hauteurReglee: number = null
  /** Point qui tire la ficelle : le bout du doigt, avec son mouvement amplifié. */
  tire: vec3 = null
  /** Décalage du doigt au repos par rapport au haut de la tringle (repère de la marionnette). */
  neutre: vec3
}

@component
export class MainsMarionnettiste extends BaseScriptComponent {
  @input
  pantin: PantinToone

  @ui.separator
  @ui.label("Schéma de contrôle")
  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Deux mains : index = main, majeur = genou, même côté", 0),
      new ComboBoxItem("Tringle d'une main, 4 ficelles de l'autre", 1)
    ])
  )
  @hint("Deux mains : chaque main tire le côté de la marionnette qui est devant elle. Une main : un doigt par membre (choisis les doigts plus bas).")
  schema: number = 0

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Main droite", 0), new ComboBoxItem("Main gauche", 1)]))
  @hint("La main qui porte la tringle (le corps pend dessous).")
  mainTringle: number = 0

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Sous la paume", 0), new ComboBoxItem("Pince pouce-index", 1)]))
  @hint("Où le haut de la tringle se place dans la main. La pince ne va qu'avec le schéma à une main.")
  priseTringle: number = 0

  @ui.label("Doigts du schéma « 4 ficelles de l'autre main »")
  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Aucun", 0),
      new ComboBoxItem("Pouce", 1),
      new ComboBoxItem("Index", 2),
      new ComboBoxItem("Majeur", 3),
      new ComboBoxItem("Annulaire", 4),
      new ComboBoxItem("Auriculaire", 5)
    ])
  )
  @hint("Doigt qui tire la main droite de la marionnette.")
  doigtMainDroite: number = 2

  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Aucun", 0),
      new ComboBoxItem("Pouce", 1),
      new ComboBoxItem("Index", 2),
      new ComboBoxItem("Majeur", 3),
      new ComboBoxItem("Annulaire", 4),
      new ComboBoxItem("Auriculaire", 5)
    ])
  )
  @hint("Doigt qui tire la main gauche de la marionnette.")
  doigtMainGauche: number = 5

  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Aucun", 0),
      new ComboBoxItem("Pouce", 1),
      new ComboBoxItem("Index", 2),
      new ComboBoxItem("Majeur", 3),
      new ComboBoxItem("Annulaire", 4),
      new ComboBoxItem("Auriculaire", 5)
    ])
  )
  @hint("Doigt qui tire le genou droit de la marionnette.")
  doigtGenouDroit: number = 3

  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Aucun", 0),
      new ComboBoxItem("Pouce", 1),
      new ComboBoxItem("Index", 2),
      new ComboBoxItem("Majeur", 3),
      new ComboBoxItem("Annulaire", 4),
      new ComboBoxItem("Auriculaire", 5)
    ])
  )
  @hint("Doigt qui tire le genou gauche de la marionnette.")
  doigtGenouGauche: number = 4

  @ui.separator
  @ui.label("Réglages")
  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("De dos (tu es le marionnettiste)", 0),
      new ComboBoxItem("Face à toi", 1),
      new ComboBoxItem("Fixe", 2)
    ])
  )
  @hint("De dos : tu vois le dos de la marionnette, sa gauche est à ta gauche.")
  orientation: number = 0

  @input
  @hint("Angle ajouté autour de la verticale, en degrés.")
  angleDegres: number = 0

  @input
  @hint("Réactivité du suivi de la main (plus haut = plus nerveux, plus bas = plus doux).")
  reactivite: number = 16

  @input
  @hint("Avant qu'une main soit vue, la marionnette attend à cette distance devant toi (cm).")
  distanceAttenteCm: number = 70

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Réglée quand la main apparaît", 0), new ComboBoxItem("Fixe (écart ci-dessous)", 1)]))
  @hint("Réglée quand la main apparaît : les ficelles se mettent juste tendues là où est ta main. Cache puis remontre la main pour refaire le réglage.")
  longueurFicelles: number = 0

  @input
  @hint("Longueur fixe : écart entre les deux mains quand les ficelles sont juste tendues (cm).")
  ecartMainsCm: number = 16

  @input
  @hint("Mou des ficelles en cm : plus grand = il faut lever le doigt plus haut pour tirer.")
  mouFicelleCm: number = 1

  @input
  @hint("Amplification des doigts : 1 = le membre monte autant que le doigt ; 2 = deux fois plus. Seul le mouvement du doigt par rapport à la paume est amplifié.")
  amplificationDoigts: number = 2

  @ui.separator
  @ui.label("Sol")
  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Auto : surface réelle sur les lunettes, plan d'essai dans Lens Studio", 0),
      new ComboBoxItem("Plan d'essai (hauteur ci-dessous)", 1),
      new ComboBoxItem("Pas de sol : le pantin pend librement", 2)
    ])
  )
  @hint("La surface sur laquelle le pantin se pose. Il ne passe jamais dessous.")
  sol: number = 0

  @input
  @hint("Plan d'essai : à combien de cm sous tes yeux (au démarrage) se trouve la surface.")
  planEssaiSousLesYeuxCm: number = 70

  @input
  @hint("Dessine le plan d'essai (seulement quand il sert).")
  montrerPlanEssai: boolean = true

  @ui.separator
  @ui.label("Ficelles")
  @input
  @hint("Matériau des ficelles (clair : le noir est invisible sur les SPECS).")
  matiereFicelle: Material

  @input
  @hint("Épaisseur des ficelles en cm.")
  epaisseurFicelleCm: number = 0.12

  private mains: HandInputData
  private ficelles: Ficelle[] = []
  private maillage: RenderMesh
  private hautLisse: vec3 = null
  private lacet = 0
  private ancre: vec3 = null
  private vues: {[main: string]: boolean} = {left: false, right: false}
  private attenteReglage: {[main: string]: number} = {left: 0, right: 0}
  /** Depuis combien de temps chaque main attend son réglage. */
  private attenteTotale: {[main: string]: number} = {left: 0, right: 0}
  /** Dernière position de la paume de chaque main (pour savoir si elle est immobile). */
  private paumePrecedente: {[main: string]: vec3} = {left: null, right: null}
  private camera: Transform
  /** La main qui porte la tringle en ce moment. */
  private porteuse: NomMain = null
  private seance: HitTestSession = null
  private ySol: number = null
  /** Dans Lens Studio : ombre ronde sous le pantin, sur le plan d'essai (montre la hauteur des pieds). */
  private ombre: Transform = null
  private attenteRayon = 0
  private surfaceAnnoncee = false

  onAwake() {
    this.mains = HandInputData.getInstance()
    this.createEvent("OnStartEvent").bind(() => this.demarrer())
  }

  private demarrer() {
    if (!this.pantin || !this.pantin.estPret()) {
      print("MainsMarionnettiste : le pantin n'est pas prêt.")
      return
    }
    this.camera = WorldCameraFinderProvider.getInstance().getComponent().getTransform()
    this.maillage = this.creerMaillageFicelle()
    this.monterFicelles()
    // En attendant une main : la marionnette pend devant toi, un peu sous les yeux.
    const p = this.camera.getWorldPosition()
    const f = this.camera.back // la caméra regarde vers son -Z local
    const devant = new vec3(f.x, 0, f.z)
    this.ancre = p.add((devant.length > 1e-3 ? devant.normalize() : new vec3(0, 0, -1)).uniformScale(this.distanceAttenteCm)).add(new vec3(0, -4, 0))
    this.preparerSol(p)
    if (this.ySol !== null) {
      // En attendant une main, le pantin est debout sur la surface.
      this.ancre = new vec3(this.ancre.x, this.ySol + this.pantin.hauteurDebout() + 0.15, this.ancre.z)
    }
    this.hautLisse = this.ancre
    this.lacet = this.lacetVoulu()
    this.createEvent("UpdateEvent").bind(() => this.surMiseAJour())
    this.createEvent("LateUpdateEvent").bind(() => {
      this.dessinerFicelles()
      this.placerOmbre()
    })
  }

  /** Refait le réglage des ficelles sur la position actuelle des mains. */
  reglerFicelles() {
    this.attenteReglage["left"] = 0.05
    this.attenteReglage["right"] = 0.05
  }

  // ---------------------------------------------------------------- Ficelles

  /**
   * Côté de la marionnette (+1 = sa gauche, -1 = sa droite) qui se trouve devant une main
   * de l'utilisateur. De dos, sa gauche est à ta gauche ; de face, c'est l'inverse.
   */
  private coteDevant(main: NomMain): number {
    const utilisateur = main === "right" ? 1 : -1
    return this.orientation === ORIENTATION_DE_DOS ? -utilisateur : utilisateur
  }

  private monterFicelles() {
    const mainT: NomMain = this.mainTringle === 0 ? "right" : "left"
    const autre: NomMain = mainT === "right" ? "left" : "right"
    // Les mains virtuelles se tiennent un peu du côté de l'utilisateur : les ficelles restent visibles.
    const z = this.orientation === ORIENTATION_DE_DOS ? -6 : 6

    if (this.schema === SCHEMA_DEUX_MAINS) {
      const deux: NomMain[] = [mainT, autre]
      for (const main of deux) {
        const cote = this.coteDevant(main)
        const suffixe = cote > 0 ? "G" : "D"
        // La main de la tringle est au-dessus de la tête, l'autre à côté.
        const centre = main === mainT ? 2.5 : this.ecartMainsCm
        this.ajouterFicelle("main" + suffixe, main, DOIGT_INDEX, new vec3(cote * (centre - 1), 0, z))
        this.ajouterFicelle("genou" + suffixe, main, DOIGT_MAJEUR, new vec3(cote * (centre + 1), 0, z))
      }
      return
    }
    const cote = this.coteDevant(autre)
    const reglages: [string, number][] = [
      ["mainD", this.doigtMainDroite],
      ["mainG", this.doigtMainGauche],
      ["genouD", this.doigtGenouDroit],
      ["genouG", this.doigtGenouGauche]
    ]
    for (const r of reglages) {
      const rang = [0, 1.5, 0.5, -0.5, -1.5, -2.5][r[1]] // pouce … auriculaire, le pouce vers la tringle
      this.ajouterFicelle(r[0], autre, r[1], new vec3(cote * (this.ecartMainsCm - rang * 2.2), 0, z))
    }
  }

  private ajouterFicelle(nom: string, main: NomMain, doigt: number, neutre: vec3) {
    if (doigt === DOIGT_AUCUN) return
    const attache = this.pantin.attache(nom)
    if (!attache) return
    const f = new Ficelle()
    f.nom = nom
    f.main = main
    f.doigt = doigt
    f.attache = attache
    f.neutre = neutre
    f.longueurFixe = attache.reposDepuisTringle.sub(f.neutre).length + this.mouFicelleCm
    f.longueur = f.longueurFixe
    f.longueurUtile = f.longueurFixe
    for (let i = 0; i < SEGMENTS; i++) {
      const o = global.scene.createSceneObject("Ficelle_" + nom + "_" + i)
      o.setParent(this.getSceneObject())
      const rmv = o.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      rmv.mesh = this.maillage
      if (this.matiereFicelle) rmv.mainMaterial = this.matiereFicelle
      o.enabled = false
      f.objets.push(o)
      f.segments.push(o.getTransform())
    }
    this.ficelles.push(f)
  }

  /** Prisme carré de côté 1, de y = 0 à y = 1 : on l'étire entre deux points. */
  private creerMaillageFicelle(): RenderMesh {
    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3},
      {name: "texture0", components: 2}
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    const coins = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5]
    ]
    for (let y = 0; y <= 1; y++) {
      for (const c of coins) {
        const n = Math.sqrt(c[0] * c[0] + c[1] * c[1])
        b.appendVerticesInterleaved([c[0], y, c[1], c[0] / n, 0, c[1] / n, c[0] + 0.5, y])
      }
    }
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      b.appendIndices([i, j, 4 + j, i, 4 + j, 4 + i])
    }
    b.updateMesh()
    return b.getMesh()
  }

  // ---------------------------------------------------------------- Boucle

  private surMiseAJour() {
    const dt = Math.min(getDeltaTime(), 1 / 30)
    if (dt <= 0) return

    const droite = this.mains.getHand("right")
    const gauche = this.mains.getHand("left")
    const suivie: {[main: string]: boolean} = {right: droite.isTracked(), left: gauche.isTracked()}
    let nomT: NomMain = this.mainTringle === 0 ? "right" : "left"
    const autre: NomMain = nomT === "right" ? "left" : "right"
    // Deux mains : si une seule main est vue, le pantin pend à celle-là.
    if (this.schema === SCHEMA_DEUX_MAINS && !suivie[nomT] && suivie[autre]) nomT = autre
    if (suivie[nomT] && this.porteuse !== nomT) {
      // La tringle change de main : les ficelles se règlent de nouveau.
      if (this.porteuse !== null) {
        this.attenteReglage["left"] = 0.5
        this.attenteReglage["right"] = 0.5
      }
      this.porteuse = nomT
    }

    // 1. Tringle. Sans main, elle ne bouge pas : aucune animation automatique.
    const cible: vec3 = suivie[nomT] ? this.priseDe(nomT === "right" ? droite : gauche) : null
    if (cible) {
      const a = 1 - Math.exp(-dt * this.reactivite)
      this.hautLisse = this.hautLisse.distance(cible) > 40 ? cible : vec3.lerp(this.hautLisse, cible, a)
    }
    let ecart = this.lacetVoulu() - this.lacet
    while (ecart > Math.PI) ecart -= 2 * Math.PI
    while (ecart < -Math.PI) ecart += 2 * Math.PI
    this.lacet += ecart * (1 - Math.exp(-dt * 6))
    const rot = quat.angleAxis(this.lacet, vec3.up())
    this.pantin.poserTringle(this.hautLisse, rot)
    this.chercherSol(dt, suivie[nomT])

    // 2. Ficelles.
    // Quand une main apparaît, on attend qu'elle reste immobile une demi-seconde, puis on règle
    // chacune de ses ficelles juste tendue entre le doigt et le membre au repos.
    const reglageAuto = this.longueurFicelles === 0
    const regler: {[main: string]: boolean} = {left: false, right: false}
    const enAttente: {[main: string]: boolean} = {left: false, right: false}
    for (const main of ["left", "right"]) {
      if (suivie[main] && !this.vues[main]) {
        this.attenteReglage[main] = 0.5
        this.attenteTotale[main] = 0
        this.paumePrecedente[main] = null
      }
      this.vues[main] = suivie[main]
      if (suivie[main] && this.attenteReglage[main] > 0) {
        const m = main === "right" ? droite : gauche
        const paume = m.getPalmCenter() || m.wrist.position
        const avant = this.paumePrecedente[main]
        this.paumePrecedente[main] = paume
        this.attenteTotale[main] += dt
        // La main bouge encore (plus de 15 cm/s) : on attend qu'elle se pose, au plus 3 secondes.
        const bouge = avant !== null && paume.distance(avant) > 15 * dt
        if (bouge && this.attenteTotale[main] < 3) this.attenteReglage[main] = Math.max(this.attenteReglage[main], 0.4)
        else this.attenteReglage[main] -= dt
        regler[main] = reglageAuto && this.attenteReglage[main] <= 0
      }
      enAttente[main] = reglageAuto && suivie[main] && this.attenteReglage[main] > 0
    }
    for (const f of this.ficelles) {
      const mainF = f.main === "right" ? droite : gauche
      const bout: vec3 = suivie[f.main] ? this.boutDuDoigt(mainF, f.doigt) : null
      if (!bout) {
        f.bout = null
        f.paume = null
        f.tire = null
        f.hauteurReglee = null
        continue
      }
      const lisse = 1 - Math.exp(-dt * 30)
      const paume = mainF.getPalmCenter() || mainF.wrist.position
      f.bout = f.bout ? vec3.lerp(f.bout, bout, lisse) : bout
      f.paume = f.paume ? vec3.lerp(f.paume, paume, lisse) : paume
      const hauteur = f.bout.y - f.paume.y
      if (f.hauteurReglee === null) f.hauteurReglee = hauteur
      if (regler[f.main]) {
        const repos = this.pantin.hautTringle().add(rot.multiplyVec3(f.attache.reposDepuisTringle))
        f.longueur = f.bout.distance(repos) + this.mouFicelleCm
        f.hauteurReglee = hauteur
      }
      // Lever un doigt de 1 cm au-dessus de la paume tire le membre de « amplification » cm.
      const gain = Math.max(this.amplificationDoigts, 0.1) - 1
      f.tire = f.bout.add(new vec3(0, gain * (hauteur - f.hauteurReglee), 0))
      // Une ficelle ne tire jamais un membre sous la surface.
      if (this.ySol !== null && f.tire.y < this.ySol + 1) f.tire = new vec3(f.tire.x, this.ySol + 1, f.tire.z)
      f.longueurUtile = suivie[f.main] && reglageAuto ? f.longueur : f.longueurFixe
      if (enAttente[f.main]) {
        // Pas encore réglée : on la montre détendue, sans tirer.
        f.tire = f.bout
        f.longueurUtile = Math.max(f.longueurUtile, f.bout.distance(this.pantin.positionAttache(f.attache)) + this.mouFicelleCm)
        continue
      }
      this.pantin.tirer(f.attache, f.tire, f.longueurUtile, dt)
    }
  }

  private priseDe(main: TrackedHand): vec3 {
    if (this.priseTringle === 1 && this.schema === SCHEMA_UNE_MAIN) {
      return main.thumbTip.position.add(main.indexTip.position).uniformScale(0.5)
    }
    return main.getPalmCenter() || main.wrist.position
  }

  private boutDuDoigt(main: TrackedHand, doigt: number): vec3 {
    switch (doigt) {
      case DOIGT_POUCE:
        return main.thumbTip.position
      case DOIGT_INDEX:
        return main.indexTip.position
      case DOIGT_MAJEUR:
        return main.middleTip.position
      case DOIGT_ANNULAIRE:
        return main.ringTip.position
      case DOIGT_AURICULAIRE:
        return main.pinkyTip.position
    }
    return null
  }

  /** Angle voulu autour de la verticale : de dos ou de face par rapport à la caméra, ou fixe. */
  private lacetVoulu(): number {
    const ajout = (this.angleDegres * Math.PI) / 180
    if (this.orientation === ORIENTATION_FIXE || !this.camera) return ajout
    const vers = this.camera.getWorldPosition().sub(this.hautLisse)
    if (vers.x * vers.x + vers.z * vers.z < 1) return this.lacet // juste au-dessus : on ne tourne pas
    return ajout + Math.atan2(vers.x, vers.z) + (this.orientation === ORIENTATION_DE_DOS ? Math.PI : 0)
  }

  // ---------------------------------------------------------------- Sol

  private preparerSol(yeux: vec3) {
    if (this.sol === SOL_AUCUN) return
    const essai = this.sol === SOL_ESSAI || global.deviceInfoSystem.isEditor()
    if (essai) {
      this.ySol = yeux.y - this.planEssaiSousLesYeuxCm
      this.pantin.poserSol(this.ySol)
      if (this.montrerPlanEssai) this.dessinerPlanEssai()
      return
    }
    try {
      const module = require("LensStudio:WorldQueryModule") as WorldQueryModule
      const options = HitTestSessionOptions.create()
      options.filter = true
      this.seance = module.createHitTestSessionWithOptions(options)
      this.seance.start()
    } catch (e) {
      print("MainsMarionnettiste : pas de recherche de surface sur cet appareil — " + e)
      this.seance = null
    }
  }

  /**
   * Sur les lunettes : un rayon vers le bas, quelques fois par seconde. Il part sous la main qui
   * porte la tringle ; tant que personne n'a pris le pantin, il part de l'endroit où il attend.
   */
  private chercherSol(dt: number, mainPorteuseVue: boolean) {
    if (!this.seance) return
    const jamaisPris = this.porteuse === null
    if (!mainPorteuseVue && !jamaisPris) return
    this.attenteRayon -= dt
    if (this.attenteRayon > 0) return
    this.attenteRayon = 0.12
    const main = this.hautLisse
    // Le rayon part sous la main (pour ne pas la toucher) et descend de 2,5 m.
    let depart = main.y - 12
    if (this.ySol !== null) depart = Math.max(depart, this.ySol + 4)
    this.seance.hitTest(new vec3(main.x, depart, main.z), new vec3(main.x, depart - 250, main.z), (touche) => {
      if (!touche) return
      // On ne garde que les surfaces à plat, nettement sous la main.
      if (touche.normal.y < 0.75 || touche.position.y > main.y - 10) return
      const y = touche.position.y
      this.ySol = this.ySol === null || Math.abs(y - this.ySol) > 12 ? y : this.ySol + (y - this.ySol) * 0.25
      this.pantin.poserSol(this.ySol)
      if (jamaisPris && this.porteuse === null) {
        // Personne ne le tient encore : il attend debout sur la surface, pas en l'air.
        const haut = this.ySol + this.pantin.hauteurDebout() + 0.15
        if (Math.abs(haut - this.hautLisse.y) > 3) this.pantin.placerDUnBloc()
        this.hautLisse = new vec3(this.hautLisse.x, haut, this.hautLisse.z)
      }
      if (!this.surfaceAnnoncee) {
        this.surfaceAnnoncee = true
        print("MainsMarionnettiste : surface trouvée, " + Math.round(main.y - y) + " cm sous la main.")
      }
    })
  }

  /** Dans Lens Studio : un plateau discret à la hauteur du plan d'essai. */
  private dessinerPlanEssai() {
    const b = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3},
      {name: "texture0", components: 2}
    ])
    b.topology = MeshTopology.Triangles
    b.indexType = MeshIndexType.UInt16
    b.appendVerticesInterleaved([-0.5, 0, -0.5, 0, 1, 0, 0, 0])
    b.appendVerticesInterleaved([0.5, 0, -0.5, 0, 1, 0, 1, 0])
    b.appendVerticesInterleaved([0.5, 0, 0.5, 0, 1, 0, 1, 1])
    b.appendVerticesInterleaved([-0.5, 0, 0.5, 0, 1, 0, 0, 1])
    b.appendIndices([0, 2, 1, 0, 3, 2, 0, 1, 2, 0, 2, 3]) // les deux faces
    b.updateMesh()
    const o = global.scene.createSceneObject("Plan_essai")
    o.setParent(this.getSceneObject())
    const rmv = o.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmv.mesh = b.getMesh()
    if (this.matiereFicelle) {
      const matiere = this.matiereFicelle.clone()
      try {
        ;(matiere.mainPass as any).baseColor = new vec4(0.6, 0.45, 0.3, 1) // bois clair : le sombre ne se voit pas sur les SPECS
      } catch (e) {}
      rmv.mainMaterial = matiere
    }
    const tr = o.getTransform()
    tr.setWorldPosition(new vec3(this.ancre.x, this.ySol - 0.05, this.ancre.z))
    tr.setWorldRotation(quat.quatIdentity())
    tr.setWorldScale(new vec3(150, 1, 130))

    // Ombre : un disque sombre (invisible sur les SPECS, où le noir est transparent).
    const d = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3},
      {name: "texture0", components: 2}
    ])
    d.topology = MeshTopology.Triangles
    d.indexType = MeshIndexType.UInt16
    d.appendVerticesInterleaved([0, 0, 0, 0, 1, 0, 0.5, 0.5])
    const n = 24
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n
      d.appendVerticesInterleaved([Math.cos(a), 0, Math.sin(a), 0, 1, 0, 0.5, 0.5])
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      d.appendIndices([0, 1 + i, 1 + j, 0, 1 + j, 1 + i])
    }
    d.updateMesh()
    const ob = global.scene.createSceneObject("Ombre_essai")
    ob.setParent(this.getSceneObject())
    const rmvO = ob.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    rmvO.mesh = d.getMesh()
    if (this.matiereFicelle) {
      const matiere = this.matiereFicelle.clone()
      try {
        ;(matiere.mainPass as any).baseColor = new vec4(0.22, 0.16, 0.1, 1)
      } catch (e) {}
      rmvO.mainMaterial = matiere
    }
    this.ombre = ob.getTransform()
  }

  /** L'ombre suit le pantin et rétrécit quand il monte. */
  private placerOmbre() {
    if (!this.ombre || this.ySol === null) return
    const haut = this.pantin.hautTringle()
    const pieds = haut.y - this.pantin.hauteurDebout() - this.ySol // hauteur des pieds pendus droit
    const r = 0.12 * this.pantin.hauteurDebout() * (1 - 0.6 * Math.min(Math.max(pieds, 0) / 30, 1))
    this.ombre.setWorldPosition(new vec3(haut.x, this.ySol + 0.1, haut.z))
    this.ombre.setWorldRotation(quat.quatIdentity())
    this.ombre.setWorldScale(new vec3(r, 1, r * 0.8))
  }

  // ---------------------------------------------------------------- Dessin

  private dessinerFicelles() {
    const ep = this.epaisseurFicelleCm
    for (const f of this.ficelles) {
      const visible = f.bout !== null
      for (const o of f.objets) {
        if (o.enabled !== visible) o.enabled = visible
      }
      if (!visible) continue
      const a = f.bout
      const b = this.pantin.positionAttache(f.attache)
      const d = a.distance(b)
      // Ficelle détendue : elle pend. Flèche d'une parabole de corde d avec ce mou en plus.
      const mou = f.longueurUtile - (f.tire || a).distance(b)
      const fleche = mou > 0 ? Math.sqrt((3 * d * mou) / 8) : 0
      const controle = a.add(b).uniformScale(0.5).add(new vec3(0, -2 * fleche, 0))
      let precedent = a
      for (let i = 1; i <= SEGMENTS; i++) {
        const t = i / SEGMENTS
        const u = 1 - t
        const p = a
          .uniformScale(u * u)
          .add(controle.uniformScale(2 * u * t))
          .add(b.uniformScale(t * t))
        const seg = p.sub(precedent)
        const l = seg.length
        const tr = f.segments[i - 1]
        tr.setWorldPosition(precedent)
        if (l > 1e-4) tr.setWorldRotation(quat.rotationFromTo(vec3.up(), seg.uniformScale(1 / l)))
        tr.setWorldScale(new vec3(ep, Math.max(l, 1e-3), ep))
        precedent = p
      }
    }
  }
}
