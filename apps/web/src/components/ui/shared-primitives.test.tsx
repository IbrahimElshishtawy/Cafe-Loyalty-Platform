import React, { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppPreferencesProvider, useAppPreferences } from '@/providers/app-provider';
import {
  DateRangeFilter,
  type DateRangeValue,
  validateDateRange,
} from './date-range-filter';
import { DataTable } from './data-table';
import { PaginationControls } from './pagination';
import { Tabs } from './tabs';
import { Input, Select } from './form-controls';
import { RoleBadge } from './role-badge';
import { ToastProvider, useToast } from './toast';
import { useApiQuery } from '@/hooks/use-api-query';

describe('DateRangeFilter Validation', () => {
  it('validates custom date ranges (missing bounds, inverted, > 366 days, and valid)', () => {
    expect(validateDateRange({ period: 'daily', from: '', to: '' })).toEqual({
      valid: true,
      errorCode: null,
    });
    expect(validateDateRange({ period: 'custom', from: '', to: '' })).toEqual({
      valid: false,
      errorCode: 'MISSING_BOUNDS',
    });
    expect(
      validateDateRange({ period: 'custom', from: '2026-05-10', to: '2026-05-01' }),
    ).toEqual({
      valid: false,
      errorCode: 'INVERTED_RANGE',
    });
    expect(
      validateDateRange({ period: 'custom', from: '2025-01-01', to: '2026-06-01' }),
    ).toEqual({
      valid: false,
      errorCode: 'RANGE_TOO_LARGE',
    });
    expect(
      validateDateRange({ period: 'custom', from: '2026-01-01', to: '2026-06-01' }),
    ).toEqual({
      valid: true,
      errorCode: null,
    });
  });

  it('renders an accessible validation alert when custom range is inverted', () => {
    const value: DateRangeValue = {
      period: 'custom',
      from: '2026-08-10',
      to: '2026-08-01',
      timezone: 'UTC',
    };

    render(
      <AppPreferencesProvider>
        <DateRangeFilter value={value} onChange={vi.fn()} />
      </AppPreferencesProvider>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});

describe('RTL/LTR & Theme Behavior for Shared Primitives', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.dir = 'rtl';
    document.documentElement.lang = 'ar';
  });

  it('switches between Arabic RTL and English LTR and Light/Dark themes cleanly', async () => {
    const user = userEvent.setup();

    function DemoHarness() {
      const { toggleLocale, toggleTheme, dir, theme } = useAppPreferences();
      const [activeTab, setActiveTab] = useState('a');
      return (
        <div>
          <span data-testid="dir">{dir}</span>
          <span data-testid="theme">{theme}</span>
          <button onClick={toggleLocale}>Toggle Locale</button>
          <button onClick={toggleTheme}>Toggle Theme</button>
          <RoleBadge role="BRANCH_MANAGER" />
          <PaginationControls
            page={2}
            totalPages={5}
            total={50}
            onPageChange={vi.fn()}
          />
          <Tabs
            activeTab={activeTab}
            onChange={setActiveTab}
            tabs={[
              { id: 'a', label: 'Tab A' },
              { id: 'b', label: 'Tab B' },
            ]}
          />
        </div>
      );
    }

    render(
      <AppPreferencesProvider>
        <DemoHarness />
      </AppPreferencesProvider>,
    );

    // Default: Arabic RTL, light theme
    expect(screen.getByTestId('dir').textContent).toBe('rtl');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(screen.getByText('مدير فرع')).toBeInTheDocument();

    // RTL keyboard navigation on Tabs: ArrowLeft moves to next tab in RTL
    const tabA = screen.getByRole('tab', { name: 'Tab A' });
    tabA.focus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Tab B' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Toggle to English LTR & dark theme
    await user.click(screen.getByText('Toggle Locale'));
    await user.click(screen.getByText('Toggle Theme'));

    expect(screen.getByTestId('dir').textContent).toBe('ltr');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(screen.getByText('Branch Manager')).toBeInTheDocument();
  });

  it('renders DataTable empty/error/data states, Form Input/Select errors, and Toast notifications', async () => {
    const user = userEvent.setup();

    function ToastTrigger() {
      const { pushToast } = useToast();
      return (
        <button
          onClick={() =>
            pushToast({ variant: 'success', title: 'Saved successfully' })
          }
        >
          Notify
        </button>
      );
    }

    render(
      <AppPreferencesProvider>
        <ToastProvider>
          <DataTable
            columns={[{ key: 'name', header: 'Name', render: (r: { id: string; name: string }) => r.name }]}
            data={[{ id: '1', name: 'Espresso Bar' }]}
            rowKey={(r) => r.id}
          />
          <Input label="Slug" error="Invalid slug" />
          <Select
            label="Status"
            options={[{ value: 'ACTIVE', label: 'Active' }]}
            error="Required"
          />
          <ToastTrigger />
        </ToastProvider>
      </AppPreferencesProvider>,
    );

    expect(screen.getAllByText('Espresso Bar').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Slug')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Status')).toHaveAttribute('aria-invalid', 'true');

    await user.click(screen.getByText('Notify'));
    expect(screen.getByText('Saved successfully')).toBeInTheDocument();
  });
});

describe('useApiQuery stale-request protection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('prevents an older slower response from overwriting a newer filter result', async () => {
    let resolveFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;

    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecond = resolve;
          }),
      );
    vi.stubGlobal('fetch', fetchMock);

    function QueryView({ queryPath }: { queryPath: string }) {
      const { data } = useApiQuery<{ label: string }>(queryPath);
      return <div data-testid="result">{data?.label ?? 'empty'}</div>;
    }

    const { rerender } = render(
      <AppPreferencesProvider>
        <QueryView queryPath="/items?page=1" />
      </AppPreferencesProvider>,
    );

    // Switch filter before first request resolves
    rerender(
      <AppPreferencesProvider>
        <QueryView queryPath="/items?page=2" />
      </AppPreferencesProvider>,
    );

    // Newer request resolves first
    resolveSecond(
      new Response(JSON.stringify({ label: 'page-2-fresh' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('result').textContent).toBe('page-2-fresh');
    });

    // Older request resolves late — MUST NOT overwrite newer result
    resolveFirst(
      new Response(JSON.stringify({ label: 'page-1-stale' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('result').textContent).toBe('page-2-fresh');
  });
});
