export type Speaker = "Basile" | "Mariette"
export type Gesture = "entrance" | "doubt" | "elbow" | "startled" | "crooked" | "hat" |
  "brag" | "call" | "offer" | "listen" | "ask" | "knock" | "tap" | "step" | "lights" | "bow"

export interface PerformanceCue {
  start: number
  end: number
  speaker: Speaker
  gesture: Gesture
  text: string
}

/** Timecodes in seconds from the first audio sample of La Cle du Mur.wav. */
export const dialogue: PerformanceCue[] = [
  {"start": 1.2, "end": 8.682, "speaker": "Basile", "gesture": "entrance", "text": "Bonsoir, Bruxelles ! J’ai trouvé la clé du Théâtre Toone. Vous pouvez m’appeler Sire Basile. Allez-y, essayez."},
  {"start": 9.465, "end": 14.627, "speaker": "Mariette", "gesture": "doubt", "text": "Sire Basile ? Avec cette clé-là, tu règnes surtout sur le buffet. Tu l’as trouvée où ?"},
  {"start": 15.161, "end": 22.117, "speaker": "Basile", "gesture": "offer", "text": "Aux Marolles ! Là où tout a commencé. Elle était quasiment historique. Enfin, elle était sous un tapis."},
  {"start": 22.952, "end": 29.298, "speaker": "Mariette", "gesture": "doubt", "text": "Vers mille huit cent trente, Antoine Genty joue dans une cave des Marolles. Toone, c’est le petit nom bruxellois d’Antoine."},
  {"start": 29.982, "end": 36.455, "speaker": "Basile", "gesture": "elbow", "text": "Dans une cave ? J’ai cherché la serrure partout. Ici ? Là ? Ah non, ça, c’est encore mon coude."},
  {"start": 37.539, "end": 43.604, "speaker": "Mariette", "gesture": "listen", "text": "Chut. Imagine la cave. Les gens du quartier descendent voir des chevaliers parler comme eux, en bruxellois."},
  {"start": 44.387, "end": 49.25, "speaker": "Basile", "gesture": "ask", "text": "Un chevalier qui parle comme mon voisin ? Il devait demander à son dragon de se garer ailleurs."},
  {"start": 49.883, "end": 55.698, "speaker": "Mariette", "gesture": "call", "text": "Et quand le roi se prenait trop au sérieux, la salle lui rappelait qu’il était en bois. Comme toi, Sire Basile."},
  {"start": 56.731, "end": 59.3, "speaker": "Basile", "gesture": "listen", "text": "Alors la couronne passait de père en fils ?"},
  {"start": 59.834, "end": 66.536, "speaker": "Mariette", "gesture": "knock", "text": "Parfois. On pouvait aussi apprendre le métier et gagner l’aval du public. Écoute. Trois petits coups pour changer d’époque."},
  {"start": 66.736, "end": 67.885, "speaker": "Mariette", "gesture": "tap", "text": "[Trois coups dans le bois]"},
  {"start": 68.969, "end": 72.509, "speaker": "Basile", "gesture": "startled", "text": "Ah ! On est en quelle année ? J’espère que mon coude a survécu."},
  {"start": 73.242, "end": 76.403, "speaker": "Mariette", "gesture": "ask", "text": "En mille neuf cent soixante-trois. Tu sais qui devient Toone Sept ?"},
  {"start": 76.935, "end": 82.96, "speaker": "Basile", "gesture": "crooked", "text": "José Géal ! On l’a adoubé avec l’épée de Charlemagne. Celui en bois, hein. L’autre n’a pas pu venir."},
  {"start": 83.643, "end": 90.014, "speaker": "Mariette", "gesture": "lights", "text": "Trois ans plus tard, José installe le théâtre près de la Grand-Place. Regarde, les fenêtres s’allument au fond de l’impasse."},
  {"start": 91.098, "end": 97.141, "speaker": "Basile", "gesture": "brag", "text": "La maison date de mille six cent quatre-vingt-seize ! L’avantage, quand ça craque, c’est qu’on peut accuser le plancher."},
  {"start": 97.824, "end": 102.497, "speaker": "Mariette", "gesture": "ask", "text": "Et Nicolas Géal devient Toone Huit en deux mille trois. Alors, ta clé, elle ouvre quoi ?"},
  {"start": 103.03, "end": 108.581, "speaker": "Basile", "gesture": "offer", "text": "L’armoire des couronnes, peut-être. Après huit, il reste de la place. J’ai mesuré avec mon chapeau."},
  {"start": 109.365, "end": 115.085, "speaker": "Mariette", "gesture": "offer", "text": "Essaie déjà de saluer. Avec ton fil au-dessus du chapeau, tu devrais pouvoir plier sans perdre toute ta dignité."},
  {"start": 116.365, "end": 121.279, "speaker": "Basile", "gesture": "hat", "text": "Mon fil s’occupe du chapeau. Ma dignité, il l’a laissée dans les Marolles."},
  {"start": 122.557, "end": 128.214, "speaker": "Mariette", "gesture": "step", "text": "Un petit pas, une révérence, puis on regarde le public. C’est lui qui décide s’il revient."},
  {"start": 129.493, "end": 134.076, "speaker": "Basile", "gesture": "brag", "text": "Vous pouvez rire. Je vous jure que mon coude ne demandera pas de rappel."},
  {"start": 135.355, "end": 142.639, "speaker": "Mariette", "gesture": "bow", "text": "Aujourd’hui encore, les marionnettes de Toone jouent au fond de l’impasse Schuddeveld. Si vous passez par la Grand-Place, venez les voir."},
  {"start": 143.622, "end": 148.602, "speaker": "Basile", "gesture": "bow", "text": "Et si vous trouvez une clé sous le tapis, rendez-la au buffet. Je connais le propriétaire."},
]

export const performanceDuration = 151.157
