import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';

const { buildWorkbook, shareFile } = vi.hoisted(() => ({ buildWorkbook: vi.fn(), shareFile: vi.fn() }));
vi.mock('../../services/export/excel', () => ({ buildWorkbook }));
vi.mock('../../services/export/share', () => ({ shareFile }));

import ExportSection from './ExportSection';

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  buildWorkbook.mockReset();
  shareFile.mockReset();
});
afterEach(() => vi.restoreAllMocks());

function renderSection() {
  render(
    <ServicesProvider services={createAppServices(makeTestDb(), () => NOW)}>
      <MemoryRouter><ExportSection /></MemoryRouter>
    </ServicesProvider>,
  );
}

describe('ExportSection: Excel', () => {
  it('shares an xlsx file named with today\'s date', async () => {
    buildWorkbook.mockResolvedValue(new Blob(['PK']));
    shareFile.mockResolvedValue('shared');
    renderSection();
    await userEvent.click(screen.getByRole('button', { name: 'Export Excel' }));
    await vi.waitFor(() => expect(shareFile).toHaveBeenCalled());
    const file = shareFile.mock.calls[0][0] as File;
    expect(file.name).toBe('daily-rep-2026-12-19.xlsx');
    expect(file.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  it('shows an error when export fails', async () => {
    buildWorkbook.mockRejectedValue(new Error('out of memory'));
    renderSection();
    await userEvent.click(screen.getByRole('button', { name: 'Export Excel' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Export failed: out of memory');
  });
});

describe('ExportSection: JSON for Claude', () => {
  function stubClipboard(writeText: (t: string) => Promise<void>) {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  }

  it('copies JSON on Copy for Claude', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    renderSection();
    stubClipboard(writeText); // after render: userEvent installs its own clipboard on first use
    await userEvent.click(screen.getByRole('button', { name: 'Copy for Claude' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Copied. Paste it into a Claude chat.');
    const doc = JSON.parse(writeText.mock.calls[0][0] as string);
    expect(doc.format).toBe('daily-rep/1');
  });

  it('shows fallback when clipboard fails', async () => {
    renderSection();
    stubClipboard(vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError')));
    await userEvent.click(screen.getByRole('button', { name: 'Copy for Claude' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't copy. Use Share JSON file instead.");
  });

  it('shares a JSON file', async () => {
    shareFile.mockResolvedValue('shared');
    renderSection();
    await userEvent.click(screen.getByRole('button', { name: 'Share JSON file' }));
    await vi.waitFor(() => expect(shareFile).toHaveBeenCalled());
    const file = shareFile.mock.calls[0][0] as File;
    expect(file.name).toBe('daily-rep-2026-12-19.json');
    expect(file.type).toBe('application/json');
  });
});

describe('ExportSection: share needs a fresh tap', () => {
  it('offers a Share file button when iOS refuses the first share', async () => {
    buildWorkbook.mockResolvedValue(new Blob(['PK']));
    shareFile
      .mockRejectedValueOnce(new DOMException('needs a tap', 'NotAllowedError'))
      .mockResolvedValueOnce('shared');
    renderSection();
    await userEvent.click(screen.getByRole('button', { name: 'Export Excel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Share file' }));
    expect(shareFile).toHaveBeenCalledTimes(2);
    expect((shareFile.mock.calls[1][0] as File).name).toBe('daily-rep-2026-12-19.xlsx');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Share file' })).not.toBeInTheDocument());
  });
});
