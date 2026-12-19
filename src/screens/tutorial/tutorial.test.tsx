import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setServices } from '../../data';
import { createFakeServices, FAKE_USER_ID } from '../menu/fakeServices';
import { isTutorialDone, tutorialStorageKey } from './progress';
import { TUTORIAL_STEPS } from './steps';
import TutorialScreen from './TutorialScreen';

afterEach(() => {
  setServices(null);
  localStorage.clear();
});

describe('TutorialScreen', () => {
  it('has the seven steps of 1.x in order', () => {
    expect(TUTORIAL_STEPS.map((s) => s.title)).toEqual([
      'Welcome to Mysteria',
      'Creating a Deck',
      'Starting a Game',
      'Battle Process',
      'Profile and Rewards',
      'Leaderboard',
      "You're Ready!",
    ]);
  });

  it('pages with Next / Previous, the dots and the arrow keys', () => {
    setServices(createFakeServices().services, { cached: true });
    render(<TutorialScreen />);
    expect(screen.getByRole('heading', { level: 2, name: 'Welcome to Mysteria' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Creating a Deck' })).toHaveFocus();
    expect(screen.getByText('Step 2 of 7')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('heading', { level: 2 }), { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { level: 2, name: 'Starting a Game' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('heading', { level: 2 }), { key: 'ArrowLeft' });
    expect(screen.getByRole('heading', { level: 2, name: 'Creating a Deck' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Step 7: You're Ready!" }));
    expect(screen.getByRole('button', { name: "Step 7: You're Ready!" })).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('button', { name: 'Play vs AI' })).toBeInTheDocument();
  });

  it('pages with the arrow keys before anything has focus, but not inside a field', () => {
    setServices(createFakeServices().services, { cached: true });
    render(<TutorialScreen />);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { level: 2, name: 'Creating a Deck' })).toBeInTheDocument();
    const field = document.createElement('input');
    document.body.append(field);
    fireEvent.keyDown(field, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { level: 2, name: 'Creating a Deck' })).toBeInTheDocument();
    field.remove();
  });

  it('remembers that the player has seen it once finished', async () => {
    setServices(createFakeServices().services, { cached: true });
    render(<TutorialScreen />);
    fireEvent.click(screen.getByRole('button', { name: "Step 7: You're Ready!" }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish' })).toBeInTheDocument());
    // Wait for the session to be restored before finishing.
    await waitFor(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
      expect(isTutorialDone(FAKE_USER_ID)).toBe(true);
    });
    expect(localStorage.getItem(tutorialStorageKey(FAKE_USER_ID))).toBe('true');
  });
});
