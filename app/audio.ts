"use client";

import * as Tone from "tone";

const instruments: { [key: string]: Tone.PolySynth | Tone.Sampler } = {};
let isInitialized = false;

let currentChordNotes: string[] = [];
let currentInstrument: string = "";
let releaseTimeout: NodeJS.Timeout | null = null; 

export const initAudio = async () => {
  if (isInitialized) return true;
  
  await Tone.start(); 

  const piano = new Tone.Sampler({
    urls: { C4: "C4.mp3", "D#4": "Ds4.mp3", "F#4": "Fs4.mp3", A4: "A4.mp3" },
    baseUrl: "https://tonejs.github.io/audio/salamander/",
  }).toDestination();
  instruments["piano"] = piano;

  const synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.05, decay: 0.2, sustain: 0.8, release: 1.5 }
  }).toDestination();
  const reverb = new Tone.Reverb(2).toDestination();
  synth.connect(reverb);
  instruments["synth"] = synth;

  const pluck = new Tone.PolySynth(Tone.FMSynth).toDestination();
  instruments["pluck"] = pluck;
  
  isInitialized = true;
  console.log("Audio Engine Ready!");
  return true;
};

// --- NEW FUNCTIONALITY: MUSIC THEORY MAPPING ---
// In Western music theory, chords are built by stacking "intervals" (semitones/half-steps) 
// on top of a root note. Here we map all 8 qualities from your right wheel.
const getChordNotes = (rootNote: string, modifier: string) => {
  // We lower the root note so the chords sound rich and deep rather than high and squeaky.
  const loweredRoot = Tone.Frequency(rootNote).transpose(-15).toNote();
  const rootFreq = Tone.Frequency(loweredRoot);

  switch (modifier) {
    case "Min":
      // Minor Triad: Root, Minor 3rd (+3 semitones), Perfect 5th (+7 semitones)
      return [loweredRoot, rootFreq.transpose(3).toNote(), rootFreq.transpose(7).toNote()];
    
    case "7th":
      // Dominant 7th: Root, Major 3rd (+4), Perfect 5th (+7), Minor 7th (+10)
      return [loweredRoot, rootFreq.transpose(4).toNote(), rootFreq.transpose(7).toNote(), rootFreq.transpose(10).toNote()];
    
    case "Maj7":
      // Major 7th: Root, Major 3rd (+4), Perfect 5th (+7), Major 7th (+11)
      return [loweredRoot, rootFreq.transpose(4).toNote(), rootFreq.transpose(7).toNote(), rootFreq.transpose(11).toNote()];
    
    case "Min7":
      // Minor 7th: Root, Minor 3rd (+3), Perfect 5th (+7), Minor 7th (+10)
      return [loweredRoot, rootFreq.transpose(3).toNote(), rootFreq.transpose(7).toNote(), rootFreq.transpose(10).toNote()];
    
    case "sus4":
      // Suspended 4th: Root, Perfect 4th (+5), Perfect 5th (+7)
      return [loweredRoot, rootFreq.transpose(5).toNote(), rootFreq.transpose(7).toNote()];
    
    case "dim":
      // Diminished Triad: Root, Minor 3rd (+3), Diminished 5th (+6)
      return [loweredRoot, rootFreq.transpose(3).toNote(), rootFreq.transpose(6).toNote()];
    
    case "aug":
      // Augmented Triad: Root, Major 3rd (+4), Augmented 5th (+8)
      return [loweredRoot, rootFreq.transpose(4).toNote(), rootFreq.transpose(8).toNote()];
    
    case "Maj":
    default:
      // Major Triad (Default): Root, Major 3rd (+4), Perfect 5th (+7)
      return [loweredRoot, rootFreq.transpose(4).toNote(), rootFreq.transpose(7).toNote()];
  }
};

// --- NEW FUNCTIONALITY: IMMEDIATE KILL SWITCH ---
// This function forcefully clears the delay timer and triggers the release phase 
// on the current instrument, silencing the audio immediately.
export const silenceAudioImmediate = () => {
  if (releaseTimeout) {
    clearTimeout(releaseTimeout);
    releaseTimeout = null;
  }
  if (currentChordNotes.length > 0) {
    const oldInst = instruments[currentInstrument];
    if (oldInst) {
      oldInst.triggerRelease(currentChordNotes);
    }
    currentChordNotes = []; // Reset memory so it knows we are currently silent
  }
};

export const updateChord = (rootNote: string | null, modifier: string | null, instrumentName: string) => {
  const instrument = instruments[instrumentName];
  if (!instrument) return;

  const newNotes = rootNote ? (modifier ? getChordNotes(rootNote, modifier) : [rootNote]) : [];
  const newNotesString = newNotes.join(",");
  const currentNotesString = currentChordNotes.join(",");

  if (newNotesString === currentNotesString && instrumentName === currentInstrument) {
    if (releaseTimeout) {
      clearTimeout(releaseTimeout);
      releaseTimeout = null;
    }
    return; 
  }

  if (newNotes.length === 0) {
    if (!releaseTimeout) {
      releaseTimeout = setTimeout(() => {
        const oldInst = instruments[currentInstrument];
        if (oldInst && currentChordNotes.length > 0) {
          oldInst.triggerRelease(currentChordNotes);
          currentChordNotes = [];
        }
        releaseTimeout = null;
      }, 150);
    }
    return;
  }

  if (releaseTimeout) {
    clearTimeout(releaseTimeout);
    releaseTimeout = null;
  }

  if (currentChordNotes.length > 0) {
    const oldInst = instruments[currentInstrument] || instrument;
    oldInst.triggerRelease(currentChordNotes);
  }

  instrument.triggerAttack(newNotes);
  currentChordNotes = newNotes;
  currentInstrument = instrumentName;
};