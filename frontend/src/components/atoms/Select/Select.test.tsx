import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Select } from './Select';

describe('Select', () => {
  test('renders options, forwards props and reports changes', async () => {
    const onChange = jest.fn();
    render(
      <Select aria-label="Role" className="w-40" onChange={onChange} defaultValue="">
        <option value="">All</option>
        <option value="ADMIN">ADMIN</option>
      </Select>,
    );
    const select = screen.getByRole('combobox', { name: 'Role' });
    expect(select).toHaveClass('w-40', 'focus:ring-primary-400');
    await userEvent.selectOptions(select, 'ADMIN');
    expect(onChange).toHaveBeenCalled();
    expect(select).toHaveValue('ADMIN');
  });
});
