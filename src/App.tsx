import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StoreProvider, useStore } from './store';
import { UIProvider, useUI } from './uiContext';
import { BurgerMenu } from './components/BurgerMenu';
import { Container } from './components/Container';
import { slotsForWidth, effectiveSlotPx, isMobileDevice } from './layout';
import { resolveBg, textColorFor } from './colors';
import { TopBarAlerts } from './todo/TopBarAlerts';
import { tabOf } from './todo/agenda';
import { SyncProvider } from './sync/SyncCenter';
import { SharedIcon, SharedTabsProvider, useShare } from './sync/ShareTab';

const LONG_PRESS_MS = 500;

function AppShell() {
  const { state, dispatch } = useStore();
  const ui = useUI();
  const share = useShare();
  const [query, setQuery] = useState('');
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [slotCount, setSlotCount] = useState(4);
  const [slotPx] = useState(() => effectiveSlotPx());
  const mobile = isMobileDevice();
  const longPressTimer = useRef<number | null>(null);
  const longPressTarget = useRef<'slot' | 'blank' | null>(null);
  const longPressSlot = useRef<{ x: number; y: number } | null>(null);

  // From the reminders and due dates drop-downs (US-022, US-023): switch to
  // the task's tab, scroll to it and briefly highlight it. The search is
  // cleared so it can't be hiding the list.
  const showTask = useCallback(
    (itemId: string, entryId: string) => {
      setQuery('');
      const tab = tabOf(state, itemId);
      if (tab && tab.id !== state.activeTab) dispatch({ type: 'SET_ACTIVE_TAB', id: tab.id });
      let tries = 0;
      const find = () => {
        const el = document.querySelector<HTMLElement>(
          `[data-item-id="${CSS.escape(itemId)}"] [data-entry-id="${CSS.escape(entryId)}"]`
        );
        if (!el) {
          if (tries++ < 40) window.setTimeout(find, 50);
          return;
        }
        el.scrollIntoView({ block: 'center' });
        el.classList.remove('todo-flash');
        void el.offsetWidth; // restart the animation if it's already showing
        el.classList.add('todo-flash');
        window.setTimeout(() => el.classList.remove('todo-flash'), 2500);
      };
      window.setTimeout(find, 0);
    },
    [state, dispatch]
  );

  useEffect(() => {
    const measure = () => {
      if (!boardRef.current) return;
      const w = boardRef.current.clientWidth;
      setSlotCount(slotsForWidth(w, 0, slotPx));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (boardRef.current) ro.observe(boardRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = state.darkMode ? 'dark' : 'light';
  }, [state.darkMode]);

  useEffect(() => {
    // Propagate the mobile slot size to root CSS var so existing consumers
    // (long-press math, drag gap calcs) see the scaled value.
    document.documentElement.style.setProperty('--slot-size', `${mobile ? 28 : 40}px`);
  }, [mobile]);

  useEffect(() => {
    if (!state.editMode && ui.resizeMode) ui.setResizeMode(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.editMode]);

  // Long-press on board-wrap (blank area) or container-grid (slots)
  const clearLongPress = useCallback(() => {
    if (longPressTimer.current != null) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    longPressTarget.current = null;
    longPressSlot.current = null;
  }, []);

  const onBoardPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (ui.modalOpen) return;
      clearLongPress();
      const target = e.target as HTMLElement;
      // Ignore if clicking inside an item or a button/input
      if (target.closest('.item') || target.closest('button') || target.closest('input') || target.closest('textarea')) return;
      const isSlot = target.closest('.container-grid') != null;
      longPressTarget.current = isSlot ? 'slot' : 'blank';
      // If on a slot, figure out the grid cell
      if (isSlot) {
        const grid = target.closest('.container-grid') as HTMLElement;
        if (grid) {
          const rect = grid.getBoundingClientRect();
          const col = Math.floor(((e.clientX - rect.left) / rect.width) * slotCount);
          const rowHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--slot-size')) || 40;
          const gap = parseFloat(getComputedStyle(grid).gap) || 4;
          const row = Math.floor((e.clientY - rect.top) / (rowHeight + gap));
          longPressSlot.current = { x: Math.max(0, col), y: Math.max(0, row) };
        }
      }
      longPressTimer.current = window.setTimeout(() => {
        const kind = longPressTarget.current;
        if (kind === 'blank') {
          dispatch({ type: 'TOGGLE_EDIT' });
        } else if (kind === 'slot') {
          if (state.editMode) {
            dispatch({ type: 'TOGGLE_EDIT' });
          } else {
            // Enter edit mode; Container will pick up the pending slot via a custom event
            const slot = longPressSlot.current;
            dispatch({ type: 'TOGGLE_EDIT' });
            if (slot) {
              setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent('hp-longpress-slot', { detail: slot })
                );
              }, 50);
            }
          }
        }
        clearLongPress();
      }, LONG_PRESS_MS);
    },
    [clearLongPress, dispatch, state.editMode, slotCount, ui.modalOpen]
  );

  const onBoardPointerUp = useCallback(() => clearLongPress(), [clearLongPress]);
  const onBoardPointerLeave = useCallback(() => clearLongPress(), [clearLongPress]);

  // Decide how many tabs fit in the top bar. Space is given up in this order
  // as tabs are added: first the spacer (search slides right), then the search
  // box shrinks down to SEARCH_MIN, and only then do tabs start being hidden.
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const tabMeasureRef = useRef<HTMLDivElement | null>(null);
  const [visibleTabCount, setVisibleTabCount] = useState(state.tabs.length);
  const SEARCH_MIN = 160;
  const TAB_GAP = 4;

  useLayoutEffect(() => {
    const measure = () => {
      const bar = topBarRef.current;
      const measurer = tabMeasureRef.current;
      if (!bar || !measurer) return;
      const cs = getComputedStyle(bar);
      const gap = parseFloat(cs.columnGap || cs.gap) || 0;
      // The search box's smallest width, from the CSS (smaller on phones).
      const search = bar.querySelector<HTMLElement>('.search');
      const searchMin = (search && parseFloat(getComputedStyle(search).minWidth)) || SEARCH_MIN;
      let available = bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - searchMin;
      let shown = 0;
      for (const child of Array.from(bar.children) as HTMLElement[]) {
        if (child === measurer || child.getClientRects().length === 0) continue;
        // Popups opened from the bar (such as Edit tab) float over the page
        // and take no room in it; counting them hid every tab.
        const pos = getComputedStyle(child).position;
        if (pos === 'fixed' || pos === 'absolute') continue;
        shown++;
        if (child.classList.contains('all-tabs') || child.classList.contains('search') || child.classList.contains('top-bar-spacer')) continue;
        available -= child.offsetWidth;
      }
      available -= gap * Math.max(0, shown - 1);
      const widths = Array.from(measurer.children).map(c => (c as HTMLElement).offsetWidth);
      let used = 0;
      let count = 0;
      for (const w of widths) {
        const next = used + (count > 0 ? TAB_GAP : 0) + w;
        if (next > available) break;
        used = next;
        count++;
      }
      setVisibleTabCount(count);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (topBarRef.current) ro.observe(topBarRef.current);
    return () => ro.disconnect();
  }, [state.tabs]);

  const visibleTabs = state.tabs.slice(0, visibleTabCount);

  return (
    <div className={'page' + (ui.resizeMode ? ' resize-active' : '')}>
      <div className="top-bar" ref={topBarRef}>
        <BurgerMenu />
        <div className="tab-measure" ref={tabMeasureRef} aria-hidden="true">
          {state.tabs.map(tab => (
            <button key={tab.id} className="tab-btn" tabIndex={-1}>
              {tab.title}
              {tab.share && <SharedIcon />}
            </button>
          ))}
        </div>
        <div className="all-tabs">
          {visibleTabs.map(tab => {
            const isActive = tab.id === state.activeTab;
            const bg = resolveBg(tab as any, state.darkMode);
            const fg = textColorFor(bg);
            return (
              <button
                key={tab.id}
                className={'tab-btn' + (isActive ? ' active' : '')}
                style={{ background: bg, color: fg }}
                onClick={() => dispatch({ type: 'SET_ACTIVE_TAB', id: tab.id })}
                title={tab.title}
              >
                {tab.title}
                {tab.share && <SharedIcon status={share.statusOf(tab.id)} />}
              </button>
            );
          })}
        </div>
        <input
          className="search"
          type="text"
          placeholder="Search items"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <div className="top-bar-spacer" />
        <TopBarAlerts showTask={showTask} />
        <label className="theme-toggle" title={state.darkMode ? 'Switch to light' : 'Switch to dark'}>
          <span className="theme-icon">{state.darkMode ? '☾' : '☀'}</span>
          <input
            type="checkbox"
            checked={state.darkMode}
            onChange={() => dispatch({ type: 'TOGGLE_DARK' })}
          />
          <span className="toggle-track" />
        </label>
      </div>
      {state.editMode && ui.resizeMode && (
        <div className="new-cat-bar">
          <button className="exit-resize-btn" onClick={() => ui.setResizeMode(false)}>
            ✓ Exit resize mode
          </button>
        </div>
      )}
      <div
        className="board-wrap"
        onPointerDown={onBoardPointerDown}
        onPointerUp={onBoardPointerUp}
        onPointerLeave={onBoardPointerLeave}
      >
        <div
          className="board"
          ref={boardRef}
          style={{ ['--slot-count' as any]: slotCount }}
        >
          <Container slotCount={slotCount} searchQuery={query} slotPx={slotPx} />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <UIProvider>
        <SyncProvider>
          <SharedTabsProvider>
            <AppShell />
          </SharedTabsProvider>
        </SyncProvider>
      </UIProvider>
    </StoreProvider>
  );
}
