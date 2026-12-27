import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import BackButton from './BackButton';

describe('BackButton', () => {
  it('goes to another page, and is read as just the name', async () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route path="/" element={<p>today</p>} />
          <Route path="/settings" element={<BackButton to="/">Back</BackButton>} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.setup().click(screen.getByRole('link', { name: 'Back' }));
    expect(screen.getByText('today')).toBeInTheDocument();
  });

  it('closes a view that has no page of its own, without submitting a form around it', async () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(<form onSubmit={onSubmit}><BackButton onClick={onClick}>Edit text</BackButton></form>);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Edit text' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
