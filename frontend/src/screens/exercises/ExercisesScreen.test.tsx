import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ServicesProvider, createAppServices } from '../../services/container';
import { makeTestDb } from '../../../test/fixtures';
import { ValidationError } from '../../lib/errors';

vi.mock('../../lib/image', () => ({ resizeImage: vi.fn() }));
import { resizeImage } from '../../lib/image';
import ExercisesScreen from './ExercisesScreen';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  vi.mocked(resizeImage).mockReset();
});

function renderScreen(services = createAppServices(makeTestDb())) {
  render(
    <ServicesProvider services={services}>
      <MemoryRouter>
        <ExercisesScreen />
      </MemoryRouter>
    </ServicesProvider>,
  );
  return services;
}

const png = () => new File(['raw'], 'a.png', { type: 'image/png' });

describe('ExercisesScreen', () => {
  it('lists exercises with thumbnails and filters by search', async () => {
    const services = createAppServices(makeTestDb());
    const squat = await services.exercises.create({ name: 'Squat', kind: 'reps', notes: '', has_photo: false });
    await services.exercises.create({ name: 'Plank', kind: 'time', notes: '', has_photo: false });
    await services.exercises.setPhoto(squat.id, new Blob(['p'], { type: 'image/jpeg' }));
    renderScreen(services);
    expect(await screen.findByText('Squat')).toBeInTheDocument();
    expect(screen.getByText('Plank')).toBeInTheDocument();
    expect(await screen.findByAltText('Squat')).toHaveAttribute('src', 'blob:fake');
    await userEvent.setup().type(screen.getByLabelText('Search exercises'), 'pla');
    await vi.waitFor(() => expect(screen.queryByText('Squat')).not.toBeInTheDocument());
    expect(screen.getByText('Plank')).toBeInTheDocument();
  });

  it('creates an exercise with name, kind and notes', async () => {
    const services = renderScreen();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.type(screen.getByLabelText('Name'), 'Plank');
    await user.click(screen.getByLabelText('Time'));
    await user.type(screen.getByLabelText('Notes'), 'keep tight');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(async () => {
      const [ex] = await services.exercises.list();
      expect(ex).toMatchObject({ name: 'Plank', kind: 'time', notes: 'keep tight' });
    });
  });

  it('shows "Name is required" and does not save an empty name', async () => {
    const services = renderScreen();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(await services.exercises.list()).toHaveLength(0);
  });

  it('resizes a chosen file and stores it via setPhoto', async () => {
    const services = renderScreen();
    const resized = new Blob(['r'], { type: 'image/jpeg' });
    vi.mocked(resizeImage).mockResolvedValue(resized);
    const setPhoto = vi.spyOn(services.exercises, 'setPhoto');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.type(screen.getByLabelText('Name'), 'Row');
    const input = screen.getByLabelText('Photo');
    expect(input).toHaveAttribute('accept', 'image/*');
    expect(input).not.toHaveAttribute('capture');
    await user.upload(input, png());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(setPhoto).toHaveBeenCalledWith(expect.any(String), resized));
    expect(resizeImage).toHaveBeenCalled();
  });

  it('shows an inline error for unsupported images', async () => {
    renderScreen();
    vi.mocked(resizeImage).mockRejectedValue(new ValidationError('Unsupported image'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.upload(screen.getByLabelText('Photo'), png());
    expect(await screen.findByText('Unsupported image')).toBeInTheDocument();
  });

  it('Remove photo calls removePhoto', async () => {
    const services = createAppServices(makeTestDb());
    const ex = await services.exercises.create({ name: 'Squat', kind: 'reps', notes: '', has_photo: false });
    await services.exercises.setPhoto(ex.id, new Blob(['p'], { type: 'image/jpeg' }));
    const removePhoto = vi.spyOn(services.exercises, 'removePhoto');
    renderScreen(services);
    const user = userEvent.setup();
    await user.click(await screen.findByText('Squat'));
    await user.click(await screen.findByRole('button', { name: 'Remove photo' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(removePhoto).toHaveBeenCalledWith(ex.id));
  });

  it('does not create a duplicate when setPhoto fails and Save is retried', async () => {
    const services = renderScreen();
    vi.mocked(resizeImage).mockResolvedValue(new Blob(['r'], { type: 'image/jpeg' }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const realSetPhoto = services.exercises.setPhoto.bind(services.exercises);
    const setPhoto = vi.spyOn(services.exercises, 'setPhoto').mockRejectedValueOnce(new Error('disk full'));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.type(screen.getByLabelText('Name'), 'Row');
    await user.upload(screen.getByLabelText('Photo'), png());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('disk full')).toBeInTheDocument();
    setPhoto.mockImplementation(realSetPhoto);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(async () => {
      const list = await services.exercises.list();
      expect(list).toHaveLength(1);
      expect(await services.exercises.getPhoto(list[0].id)).not.toBeNull();
    });
  });
});
