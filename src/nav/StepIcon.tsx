import { ArrowUp, Crossing, Flag, Steps, TurnBack, TurnLeft, TurnRight } from '../app/icons';
import type { Step } from '../core/directions';

/** The arrow for a step in the turn banner; the instruction text always says the same in words. */
export function StepIcon({ step }: { step: Step }) {
  if (step.kind === 'arrive') return <Flag size={28} />;
  if (step.kind === 'steps') return <Steps size={28} />;
  if (step.kind === 'cross') return <Crossing size={28} />;
  switch (step.turn) {
    case 'slight_left':
    case 'left':
    case 'sharp_left':
      return <TurnLeft size={28} />;
    case 'slight_right':
    case 'right':
    case 'sharp_right':
      return <TurnRight size={28} />;
    case 'back':
      return <TurnBack size={28} />;
    default:
      return <ArrowUp size={28} />;
  }
}
