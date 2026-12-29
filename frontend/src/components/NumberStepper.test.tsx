import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NumberStepper from './NumberStepper';

function setup(start: number, props: Partial<Parameters<typeof NumberStepper>[0]> = {}) {
  const onChange = vi.fn();
  function Host() {
    const [value, setValue] = useState(start);
    return <NumberStepper label="Set 1" unit="reps" max={999} {...props} value={value} onChange={(n) => { onChange(n); setValue(n); }} />;
  }
  render(<Host />);
  return { user: userEvent.setup(), onChange };
}
const button = (name: string) => screen.getByRole('button', { name });
async function type(user: ReturnType<typeof userEvent.setup>, text: string, end = '{Enter}') {
  await user.click(screen.getByRole('button', { name: /tap to type/ }));
  const input = screen.getByRole('textbox', { name: 'Set 1' });
  await user.clear(input);
  await user.type(input, text + end);
}

describe('NumberStepper', () => {
  it('steps up and down, and stops at 0 and at the most', async () => {
    const { user, onChange } = setup(1, { max: 2 });
    await user.click(button('More, Set 1'));
    expect(button('More, Set 1')).toBeDisabled();
    await user.click(button('Less, Set 1'));
    await user.click(button('Less, Set 1'));
    expect(button('Less, Set 1')).toBeDisabled();
    expect(onChange.mock.calls.flat()).toEqual([2, 1, 0]);
  });

  it('a tap on the number lets you type it', async () => {
    const { user } = setup(30, { unit: 's' });
    await type(user, '45');
    expect(button('Set 1: 45 s, tap to type')).toBeInTheDocument();
  });

  it('leaving the field keeps the number, Escape does not', async () => {
    const { user, onChange } = setup(8);
    await type(user, '12', '{Tab}');
    expect(onChange).toHaveBeenLastCalledWith(12);
    await type(user, '99', '{Escape}');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(button('Set 1: 12 reps, tap to type')).toBeInTheDocument();
  });

  it.each(['', 'abc', '-3', '8,5', '1000'])('"%s" goes back to the number before', async (text) => {
    const { user, onChange } = setup(8);
    await type(user, text);
    expect(onChange).not.toHaveBeenCalled();
    expect(button('Set 1: 8 reps, tap to type')).toBeInTheDocument();
  });

  it('kg takes a comma, and steps by 2.5', async () => {
    const { user, onChange } = setup(10, { unit: 'kg', decimal: true, step: 2.5, max: 1000 });
    await type(user, '12,3');
    await user.click(button('More, Set 1'));
    expect(onChange.mock.calls.flat()).toEqual([12.3, 14.8]);
  });
});
