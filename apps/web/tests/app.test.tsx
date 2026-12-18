import { expect, test } from 'rstack/test';
import { render, screen } from '@testing-library/react';
import { App } from '../src/App';

test('shows a loading state before the release data arrives', () => {
  window.localStorage.clear();
  globalThis.fetch = () => new Promise<Response>(() => {});
  render(<App />);
  expect(screen.getByText('Loading...')).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toBeInTheDocument();
  expect(document.documentElement.dataset.theme).toBe('dark');
});

test('restores saved light theme from localStorage', () => {
  window.localStorage.setItem('railprint-theme', 'light');
  globalThis.fetch = () => new Promise<Response>(() => {});
  render(<App />);
  expect(document.documentElement.dataset.theme).toBe('light');
  window.localStorage.clear();
});
