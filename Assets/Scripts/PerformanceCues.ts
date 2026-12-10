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

/** Timecodes in seconds from the first audio sample of La Cle du Mur.wav (French audio). */
export const dialogue: PerformanceCue[] = [
  {"start": 1.2, "end": 8.682, "speaker": "Basile", "gesture": "entrance", "text": "Good evening, Brussels! I found the key to the Théâtre Toone. You may call me Sire Basile. Go on, try it."},
  {"start": 9.465, "end": 14.627, "speaker": "Mariette", "gesture": "doubt", "text": "Sire Basile? With that key you mostly rule over the buffet. Where did you find it?"},
  {"start": 15.161, "end": 22.117, "speaker": "Basile", "gesture": "offer", "text": "In the Marolles! Where it all began. It was practically historic. Well, it was under a rug."},
  {"start": 22.952, "end": 29.298, "speaker": "Mariette", "gesture": "doubt", "text": "Around eighteen thirty, Antoine Genty performs in a cellar in the Marolles. Toone is Antoine's Brussels nickname."},
  {"start": 29.982, "end": 36.455, "speaker": "Basile", "gesture": "elbow", "text": "In a cellar? I looked for the keyhole everywhere. Here? There? Oh no, that's just my elbow again."},
  {"start": 37.539, "end": 43.604, "speaker": "Mariette", "gesture": "listen", "text": "Shh. Picture the cellar. The neighborhood folk come down to watch knights talk just like them, in Brussels dialect."},
  {"start": 44.387, "end": 49.25, "speaker": "Basile", "gesture": "ask", "text": "A knight who talks like my neighbor? He must have asked his dragon to park elsewhere."},
  {"start": 49.883, "end": 55.698, "speaker": "Mariette", "gesture": "call", "text": "And when the king took himself too seriously, the audience reminded him he was made of wood. Just like you, Sire Basile."},
  {"start": 56.731, "end": 59.3, "speaker": "Basile", "gesture": "listen", "text": "So the crown was passed down from father to son?"},
  {"start": 59.834, "end": 66.536, "speaker": "Mariette", "gesture": "knock", "text": "Sometimes. You could also learn the trade and win the audience's approval. Listen. Three little knocks to change eras."},
  {"start": 66.736, "end": 67.885, "speaker": "Mariette", "gesture": "tap", "text": "[Three knocks on wood]"},
  {"start": 68.969, "end": 72.509, "speaker": "Basile", "gesture": "startled", "text": "Ah! What year is it? I hope my elbow survived."},
  {"start": 73.242, "end": 76.403, "speaker": "Mariette", "gesture": "ask", "text": "Nineteen sixty-three. Do you know who becomes Toone the Seventh?"},
  {"start": 76.935, "end": 82.96, "speaker": "Basile", "gesture": "crooked", "text": "José Géal! He was knighted with Charlemagne's sword. The wooden one, mind you. The other one couldn't make it."},
  {"start": 83.643, "end": 90.014, "speaker": "Mariette", "gesture": "lights", "text": "Three years later, José sets up the theater near the Grand-Place. Look, the windows are lighting up at the end of the alley."},
  {"start": 91.098, "end": 97.141, "speaker": "Basile", "gesture": "brag", "text": "The house dates from sixteen ninety-six! The advantage when it creaks is that you can blame the floor."},
  {"start": 97.824, "end": 102.497, "speaker": "Mariette", "gesture": "ask", "text": "And Nicolas Géal becomes Toone the Eighth in two thousand three. So, what does your key open?"},
  {"start": 103.03, "end": 108.581, "speaker": "Basile", "gesture": "offer", "text": "The crown cupboard, maybe. After the eighth, there's still room. I measured with my hat."},
  {"start": 109.365, "end": 115.085, "speaker": "Mariette", "gesture": "offer", "text": "Try bowing first. With your string above the hat, you should be able to bend without losing all your dignity."},
  {"start": 116.365, "end": 121.279, "speaker": "Basile", "gesture": "hat", "text": "My string takes care of the hat. My dignity, it left in the Marolles."},
  {"start": 122.557, "end": 128.214, "speaker": "Mariette", "gesture": "step", "text": "A small step, a bow, then we look at the audience. They decide whether it comes back."},
  {"start": 129.493, "end": 134.076, "speaker": "Basile", "gesture": "brag", "text": "You may laugh. I promise my elbow won't ask for an encore."},
  {"start": 135.355, "end": 142.639, "speaker": "Mariette", "gesture": "bow", "text": "To this day, Toone's puppets still perform at the end of Impasse Schuddeveld. If you pass by the Grand-Place, come see them."},
  {"start": 143.622, "end": 148.602, "speaker": "Basile", "gesture": "bow", "text": "And if you find a key under the rug, return it to the buffet. I know the owner."},
]

export const performanceDuration = 151.157
