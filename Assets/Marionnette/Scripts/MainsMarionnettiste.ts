/**
 * MainsMarionnettiste — pilote le pantin avec les mains.
 *
 * La tringle pend sous la paume d'une main. Quatre ficelles partent du bout des
 * doigts vers les deux mains et les deux genoux de la marionnette. Lever un
 * doigt tend sa ficelle et tire le membre ; une ficelle tire mais ne pousse pas.
 *
 * Deux schémas, au choix dans l'inspecteur :
 *  - « Deux mains » : chaque main tire son côté (index = main, majeur = genou).
 *  - « Tringle d'une main, 4 ficelles de l'autre » : un doigt par membre.
 *
 * Longueur des ficelles : par défaut elle se règle toute seule quand une main
 * apparaît (ses ficelles sont alors juste tendues, où que soit la main). Cacher
 * puis remontrer la main refait le réglage.
 *
 * Dans l'aperçu de Lens Studio il n'y a pas de vraies mains : une démonstration
 * automatique fait bouger des mains virtuelles et lève les doigts à tour de rôle.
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
  @hint("Longueur fixe et démonstration : écart entre les deux mains quand les ficelles sont juste tendues (cm).")
  ecartMainsCm: number = 16

  @input
  @hint("Mou des ficelles en cm : plus grand = il faut lever le doigt plus haut pour tirer.")
  mouFicelleCm: number = 1

  @ui.separator
  @ui.label("Ficelles")
  @input
  @hint("Matériau des ficelles (clair : le noir est invisible sur les SPECS).")
  matiereFicelle: Material

  @input
  @hint("Épaisseur des ficelles en cm.")
  epaisseurFicelleCm: number = 0.12

  @ui.separator
  @ui.label("Aperçu")
  @input
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Seulement dans Lens Studio", 0),
      new ComboBoxItem("Toujours quand aucune main n'est vue", 1),
      new ComboBoxItem("Jamais", 2)
    ])
  )
  @hint("Démonstration automatique quand aucune main n'est suivie.")
  demo: number = 0

  private mains: HandInputData
  private ficelles: Ficelle[] = []
  private maillage: RenderMesh
  private temps = 0
  private hautLisse: vec3 = null
  private lacet = 0
  private ancre: vec3 = null
  private mainVue = false
  private vues: {[main: string]: boolean} = {left: false, right: false}
  private attenteReglage: {[main: string]: number} = {left: 0, right: 0}
  private camera: Transform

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
    this.hautLisse = this.ancre
    this.lacet = this.lacetVoulu()
    this.createEvent("UpdateEvent").bind(() => this.surMiseAJour())
    this.createEvent("LateUpdateEvent").bind(() => this.dessinerFicelles())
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
    this.temps += dt

    const droite = this.mains.getHand("right")
    const gauche = this.mains.getHand("left")
    const suivie: {[main: string]: boolean} = {right: droite.isTracked(), left: gauche.isTracked()}
    const nomT: NomMain = this.mainTringle === 0 ? "right" : "left"
    if (suivie["right"] || suivie["left"]) this.mainVue = true

    const enDemo =
      !suivie["right"] &&
      !suivie["left"] &&
      (this.demo === 1 || (this.demo === 0 && global.deviceInfoSystem.isEditor() && !this.mainVue))

    // 1. Tringle.
    let cible: vec3 = null
    if (suivie[nomT]) {
      cible = this.priseDe(nomT === "right" ? droite : gauche)
    } else if (enDemo) {
      cible = this.tringleDemo()
    }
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

    // 2. Ficelles.
    // Quand une main apparaît, on attend une demi-seconde qu'elle se pose, puis on règle
    // chacune de ses ficelles juste tendue entre le doigt et le membre au repos.
    const reglageAuto = this.longueurFicelles === 0
    const regler: {[main: string]: boolean} = {left: false, right: false}
    const enAttente: {[main: string]: boolean} = {left: false, right: false}
    for (const main of ["left", "right"]) {
      if (suivie[main] && !this.vues[main]) this.attenteReglage[main] = 0.5
      this.vues[main] = suivie[main]
      if (suivie[main] && this.attenteReglage[main] > 0) {
        this.attenteReglage[main] -= dt
        regler[main] = reglageAuto && this.attenteReglage[main] <= 0
      }
      enAttente[main] = reglageAuto && suivie[main] && this.attenteReglage[main] > 0
    }
    for (const f of this.ficelles) {
      let bout: vec3 = null
      if (suivie[f.main]) {
        bout = this.boutDuDoigt(f.main === "right" ? droite : gauche, f.doigt)
      } else if (enDemo) {
        bout = this.doigtDemo(f, rot)
      }
      if (!bout) {
        f.bout = null
        continue
      }
      f.bout = f.bout ? vec3.lerp(f.bout, bout, 1 - Math.exp(-dt * 30)) : bout
      if (regler[f.main]) {
        const repos = this.hautLisse.add(rot.multiplyVec3(f.attache.reposDepuisTringle))
        f.longueur = f.bout.distance(repos) + this.mouFicelleCm
      }
      f.longueurUtile = suivie[f.main] && reglageAuto ? f.longueur : f.longueurFixe
      if (enAttente[f.main]) {
        // Pas encore réglée : on la montre détendue, sans tirer.
        f.longueurUtile = Math.max(f.longueurUtile, f.bout.distance(this.pantin.positionAttache(f.attache)) + this.mouFicelleCm)
        continue
      }
      this.pantin.tirer(f.attache, f.bout, f.longueurUtile, dt)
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

  // ---------------------------------------------------------------- Démonstration (aperçu)

  private tringleDemo(): vec3 {
    const t = this.temps
    return this.ancre.add(
      new vec3(5 * Math.sin(t * 0.9), 1.6 * Math.sin(t * 2.3) + 2.5 * Math.max(0, Math.sin(t * 0.45)), 2.5 * Math.sin(t * 0.6 + 1))
    )
  }

  private doigtDemo(f: Ficelle, rot: quat): vec3 {
    // Chaque doigt se lève à son tour, sur un cycle de 6 secondes.
    const ordre = ["mainG", "mainD", "genouG", "genouD"].indexOf(f.nom)
    const phase = (this.temps / 6 + ordre * 0.25) % 1
    const leve = phase < 0.3 ? Math.pow(Math.sin((Math.PI * phase) / 0.3), 2) : 0
    const amplitude = f.nom.indexOf("genou") === 0 ? 9 : 12
    const repos = this.hautLisse.add(rot.multiplyVec3(f.neutre))
    return repos.add(new vec3(0, -1.5 + leve * amplitude * this.pantin.echelle() * 1.9, 0))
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
      // Ficelle détendue : elle pend. Flèche d'une parabole de corde d et de longueur L.
      const fleche = d < f.longueurUtile ? Math.sqrt((3 * d * (f.longueurUtile - d)) / 8) : 0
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
