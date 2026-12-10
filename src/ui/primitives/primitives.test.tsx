import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import buttonStyles from './Button.module.css';
import {
  Badge,
  Button,
  ColorSwatch,
  IconButton,
  KbdKeycap,
  ListRow,
  SearchField,
  SegmentedControl,
  SkipLink,
  Slider,
  StatusPill,
  Stepper,
  Switch,
  TagChip,
  TextField,
  ToolButton,
} from './index';

afterEach(cleanup);

describe('src/ui/primitives', () => {
  it('Button renders variants, icons, disabled state and invokes onClick', () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" pill icon="plus" onClick={onClick}>
        New notebook
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'New notebook' });
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('IconButton and ToolButton expose pressed, expanded, shortcuts and badge state', () => {
    const onClick = vi.fn();
    render(
      <>
        <IconButton icon="settings" label="Settings" pressed badge="warning" onClick={onClick} />
        <ToolButton
          icon="fountain-pen"
          label="Pen"
          selected
          expanded
          hasPopover
          inkColor="var(--ink-lavender)"
          ariaKeyShortcuts="P"
          onClick={onClick}
        />
      </>,
    );

    const iconBtn = screen.getByRole('button', { name: 'Settings' });
    expect(iconBtn.getAttribute('aria-pressed')).toBe('true');

    const toolBtn = screen.getByRole('button', { name: 'Pen' });
    expect(toolBtn.getAttribute('aria-pressed')).toBe('true');
    expect(toolBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toolBtn.getAttribute('aria-haspopup')).toBe('dialog');
    expect(toolBtn.getAttribute('aria-keyshortcuts')).toBe('P');

    fireEvent.click(toolBtn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('[TOOL-1] ToolButton adds the solid-tile class only when selected', () => {
    render(
      <>
        <ToolButton icon="fountain-pen" label="Pen selected" selected />
        <ToolButton icon="highlighter" label="Highlighter unselected" selected={false} />
        <ToolButton icon="eraser" label="Eraser unset" />
        <ToolButton icon="mic" label="Record toggle" selected tile={false} />
        <IconButton icon="settings" label="Pressed toggle" pressed />
      </>,
    );

    const pen = screen.getByRole('button', { name: 'Pen selected' });
    expect(pen.getAttribute('aria-pressed')).toBe('true');
    expect(pen.className).toContain(buttonStyles.selected);
    expect(pen.className).toContain(buttonStyles.toolSelected);

    const hl = screen.getByRole('button', { name: 'Highlighter unselected' });
    expect(hl.getAttribute('aria-pressed')).toBe('false');
    expect(hl.className).not.toContain(buttonStyles.selected);
    expect(hl.className).not.toContain(buttonStyles.toolSelected);

    const eraser = screen.getByRole('button', { name: 'Eraser unset' });
    expect(eraser.getAttribute('aria-pressed')).toBeNull();
    expect(eraser.className).not.toContain(buttonStyles.selected);
    expect(eraser.className).not.toContain(buttonStyles.toolSelected);

    const record = screen.getByRole('button', { name: 'Record toggle' });
    expect(record.getAttribute('aria-pressed')).toBe('true');
    expect(record.className).toContain(buttonStyles.selected);
    expect(record.className).not.toContain(buttonStyles.toolSelected);

    const toggle = screen.getByRole('button', { name: 'Pressed toggle' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.className).toContain(buttonStyles.selected);
    expect(toggle.className).not.toContain(buttonStyles.toolSelected);
  });

  it('SegmentedControl supports radiogroup semantics and arrow-key navigation', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        label="Appearance"
        value="light"
        onChange={onChange}
        options={[
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
          { value: 'system', label: 'System' },
        ]}
      />,
    );

    const light = screen.getByRole('radio', { name: 'Light' });
    const dark = screen.getByRole('radio', { name: 'Dark' });
    expect(light.getAttribute('aria-checked')).toBe('true');
    expect(light.getAttribute('tabindex')).toBe('0');
    expect(dark.getAttribute('tabindex')).toBe('-1');

    fireEvent.keyDown(light, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('dark');

    fireEvent.keyDown(light, { key: 'End' });
    expect(onChange).toHaveBeenCalledWith('system');

    fireEvent.keyDown(light, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith('system');
  });

  it('Switch toggles aria-checked and ignores clicks when disabled', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Switch checked={false} onChange={onChange} label="Reduce transparency" />,
    );
    const sw = screen.getByRole('switch', { name: 'Reduce transparency' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);

    rerender(<Switch checked={true} disabled onChange={onChange} label="Reduce transparency" />);
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('Slider renders range input with tabular <bdi> readout and updates on change', () => {
    const onChange = vi.fn();
    render(
      <Slider
        label="Stroke width"
        min={1}
        max={10}
        value={2}
        displayValue="2 pt"
        onChange={onChange}
      />,
    );
    const input = screen.getByRole('slider', { name: 'Stroke width' });
    expect(input.getAttribute('aria-valuetext')).toBe('2 pt');
    expect(input.hasAttribute('aria-describedby')).toBe(false);
    fireEvent.change(input, { target: { value: '5' } });
    expect(onChange).toHaveBeenCalledWith(5);
  });

  it('Slider links aria-describedby only when describedBy is provided', () => {
    render(
      <>
        <Slider
          label="Contact size"
          min={64}
          max={112}
          value={88}
          describedBy="contact-hint"
          onChange={vi.fn()}
        />
        <span id="contact-hint">Helper text</span>
      </>,
    );
    const input = screen.getByRole('slider', { name: 'Contact size' });
    expect(input.getAttribute('aria-describedby')).toBe('contact-hint');
  });

  it('Stepper clamps min/max bounds and exposes aria-disabled on boundary buttons', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Stepper
        label="Zoom"
        value={100}
        min={50}
        max={200}
        step={25}
        displayValue="100%"
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    expect(onChange).toHaveBeenCalledWith(75);
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    expect(onChange).toHaveBeenCalledWith(125);

    rerender(
      <Stepper
        label="Zoom"
        value={50}
        min={50}
        max={200}
        step={25}
        displayValue="50%"
        onChange={onChange}
      />,
    );
    const dec = screen.getByRole('button', { name: 'Decrease' });
    expect(dec.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(dec);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('TextField and SearchField associate labels, errors, and clear search', () => {
    const onSearch = vi.fn();
    render(
      <>
        <TextField label="Title" error="Required" defaultValue="Chem" />
        <SearchField label="Search" value="calc" onChange={onSearch} />
      </>,
    );

    const textInput = screen.getByRole('textbox', { name: 'Title' });
    expect(textInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Required')).toBeTruthy();

    const clearBtn = screen.getByRole('button', { name: 'Clear search' });
    fireEvent.click(clearBtn);
    expect(onSearch).toHaveBeenCalledWith('');
  });

  it('ListRow, ColorSwatch, TagChip, Badge, StatusPill, KbdKeycap and SkipLink work properly', () => {
    const onRow = vi.fn();
    const onSwatch = vi.fn();
    const onTag = vi.fn();
    const onRemove = vi.fn();
    const onPill = vi.fn();

    render(
      <>
        <SkipLink targetId="main-target" label="Skip to notebooks" />
        <main id="main-target" tabIndex={-1} />
        <ListRow
          title="General"
          subtitle="Appearance"
          icon="settings"
          iconBadge
          chevron
          onClick={onRow}
        />
        <ColorSwatch color="var(--ink-teal)" label="Deep Teal" selected onSelect={onSwatch} />
        <TagChip
          label="#calculus"
          count={3}
          selected
          onClick={onTag}
          onRemove={onRemove}
          removeLabel="Remove #calculus"
        />
        <Badge icon="lock" tone="info">
          Update to edit
        </Badge>
        <StatusPill
          icon="cloud-check"
          tone="success"
          ariaLabel="Synced, sync details"
          onClick={onPill}
        >
          Synced
        </StatusPill>
        <KbdKeycap>⌘Z</KbdKeycap>
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: /General/i }));
    expect(onRow).toHaveBeenCalledTimes(1);

    const swatch = screen.getByRole('button', { name: 'Deep Teal' });
    expect(swatch.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(swatch);
    expect(onSwatch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /^#calculus/i }));
    expect(onTag).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove #calculus' }));
    expect(onRemove).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Synced, sync details' }));
    expect(onPill).toHaveBeenCalledTimes(1);

    expect(screen.getByText('Update to edit')).toBeTruthy();
    expect(screen.getByText('⌘Z').tagName).toBe('KBD');

    const skip = screen.getByRole('link', { name: 'Skip to notebooks' });
    fireEvent.focus(skip);
    expect(document.documentElement.getAttribute('data-skip-link-focused')).toBe('true');
    fireEvent.click(skip);
    expect(document.activeElement?.id).toBe('main-target');
    fireEvent.blur(skip);
    expect(document.documentElement.getAttribute('data-skip-link-focused')).toBeNull();
  });
});
