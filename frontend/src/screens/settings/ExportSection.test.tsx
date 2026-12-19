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
