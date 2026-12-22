import type { Challenge } from '../types/game';

export const CHALLENGES: Challenge[] = [
  { id: 'robot-on-a-date', title: 'Robot on a first date', prompt: 'Act like a robot trying very hard to seem casual on a first date.', hint: 'Give your elbows a little mechanical confidence.', category: 'CHARACTER', poseTemplateId: 'robot-greeting', durationSeconds: 9 },
  { id: 'invisible-orchestra', title: 'The invisible orchestra', prompt: 'Conduct the world’s most dramatic orchestra. The finale is approaching.', hint: 'Make the final beat count.', category: 'DRAMA', poseTemplateId: 'conductor', durationSeconds: 9 },
  { id: 'penguin-superhero', title: 'Penguin superhero landing', prompt: 'You have just landed on an iceberg to save the day. Own the moment.', hint: 'Hold your heroic landing.', category: 'ACTION', poseTemplateId: 'hero-landing', durationSeconds: 9 },
  { id: 'spaghetti-spy', title: 'The spaghetti spy', prompt: 'Sneak past the world’s most suspicious plate of spaghetti.', hint: 'Freeze when you think you have been spotted.', category: 'SILLY', poseTemplateId: 'sneaky-step', durationSeconds: 9 },
  { id: 'weather-presenter', title: 'Weather from another planet', prompt: 'Present a very serious forecast for a planet where it rains marshmallows.', hint: 'Point to the imaginary forecast with conviction.', category: 'IMPROV', poseTemplateId: 'presenter', durationSeconds: 9 },
  { id: 'tiny-victory', title: 'The tiny victory', prompt: 'Celebrate the smallest achievement as if you just won the universe.', hint: 'Give the celebration a big finish.', category: 'CELEBRATION', poseTemplateId: 'victory', durationSeconds: 9 },
  { id: 'museum-statue', title: 'Museum statue after hours', prompt: 'Come to life as a statue that has heard a very surprising secret.', hint: 'Make your final pose statue-still.', category: 'CHARACTER', poseTemplateId: 'statue', durationSeconds: 9 },
  { id: 'slow-motion', title: 'Slow-motion action hero', prompt: 'Dodge an imaginary obstacle in the slowest, most cinematic way possible.', hint: 'Keep the movement controlled.', category: 'ACTION', poseTemplateId: 'dodge', durationSeconds: 9 },
];

export function getChallenge(index?: number): Challenge {
  const chosen = typeof index === 'number' ? index % CHALLENGES.length : Math.floor(Math.random() * CHALLENGES.length);
  return CHALLENGES[chosen];
}
