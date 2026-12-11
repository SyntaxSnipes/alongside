import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Book, Building, Bus, Check, Chevron, Close, Gate, Home, Parking, Pin, Search } from '../app/icons';
import { CATEGORY_LABEL, exactPlace, matchCount, searchPlaces } from '../core/place-search';
import { STEP_FREE_SHORT, placeStepFree } from '../core/places';
import type { Place, PlaceCategory } from '../core/schema';

/** The picture in each result's tile (design B2): decorative, the words carry the meaning. */
const CATEGORY_ICON: Record<PlaceCategory, ReactNode> = {
  dorm: <Home size={20} />,
  classroom: <Building size={20} />,
  library: <Book size={20} />,
  services: <Building size={20} />,
  clinic: <Building size={20} />,
  sports: <Building size={20} />,
  prayer: <Building size={20} />,
  gate: <Gate size={20} />,
  bus_stop: <Bus size={20} />,
  parking: <Parking size={20} />,
  other: <Pin size={20} />,
};

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * A place picker following the WAI-ARIA APG combobox pattern, "list autocomplete without automatic
 * selection": typing filters a listbox of places shown under the input; the input keeps focus and
 * the highlighted option is named by aria-activedescendant. Up and Down move through the list,
 * Enter picks, Escape closes (or clears, if already closed), Tab leaves without picking.
 * Results are grouped by category in a fixed order, and a polite status announces how many
 * places match once typing pauses.
 */

interface LocationChoice {
  /** The value meaning "my location" (the page's own constant). */
  value: string;
  /** Text shown in the input once a location is found, else null. */
  chosenText: string | null;
  /** Ask for the location; the page sets the value when it is found. */
  onPick(): void;
}

interface Props {
  label: string;
  places: readonly Place[];
  /** A place id, location.value, or '' for nothing chosen. */
  value: string;
  onChange(value: string): void;
  /** Start only: "Use my location", always the first option. */
  location?: LocationChoice;
}

type Option = { kind: 'location' } | { kind: 'place'; place: Place; aka?: string };

const ANNOUNCE_DELAY_MS = 400;

export function PlaceCombobox({ label, places, value, onChange, location }: Props) {
  const base = useId();
  const ids = { label: `${base}-label`, input: `${base}-input`, hint: `${base}-hint`, list: `${base}-list` };
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [announce, setAnnounce] = useState('');

  // A value set from outside (swap, "my location" found) replaces whatever was being typed.
  useEffect(() => {
    if (value !== '') setEditing(false);
  }, [value]);

  const chosen = places.find((p) => p.id === value);
  const display = editing ? text : location && value === location.value ? (location.chosenText ?? '') : (chosen?.name ?? '');
  const query = editing ? text : '';
  const groups = useMemo(() => searchPlaces(places, query), [places, query]);
  const count = matchCount(groups);

  const options: Option[] = useMemo(
    () => [
      ...(location ? [{ kind: 'location' } as const] : []),
      ...groups.flatMap((g) => g.matches.map((m) => ({ kind: 'place' as const, place: m.place }))),
    ],
    [groups, location],
  );
  const expanded = open && options.length > 0;
  const optionId = (i: number) => `${base}-opt-${i}`;

  // Keep the highlighted option in view.
  useEffect(() => {
    if (expanded && active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [expanded, active]);

  // Announce the number of matches once typing pauses, not on every key.
  useEffect(() => {
    if (!open) {
      setAnnounce('');
      return;
    }
    const msg = count === 0 ? 'No places match.' : `${count} ${count === 1 ? 'place matches' : 'places match'}${query.trim() ? '' : ': type to narrow the list'}.`;
    const t = setTimeout(() => setAnnounce(msg), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(t);
  }, [open, count, query]);

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const pick = (o: Option) => {
    setEditing(false);
    setText('');
    close();
    if (o.kind === 'location') location!.onPick();
    else onChange(o.place.id);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const n = options.length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) {
          setOpen(true);
          setActive(e.altKey ? -1 : 0);
        } else if (n) setActive((a) => (a + 1) % n);
        return;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) {
          setOpen(true);
          setActive(n - 1);
        } else if (n) setActive((a) => (a <= 0 ? n - 1 : a - 1));
        return;
      case 'Enter': {
        if (!open) return; // the form's own Enter: find the route
        e.preventDefault();
        const only = count === 1 ? options.find((o) => o.kind === 'place') : undefined;
        if (active >= 0 && options[active]) pick(options[active]!);
        else if (only) pick(only);
        else close();
        return;
      }
      case 'Escape':
        if (open) {
          e.preventDefault();
          close();
        } else if (display) {
          e.preventDefault();
          setEditing(true);
          setText('');
          if (value) onChange('');
        }
        return;
      case 'Tab':
        close();
        return;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'Home':
      case 'End':
        setActive(-1); // the caret moves in the text, as in the APG example
        return;
    }
  };

  const onType = (v: string) => {
    setEditing(true);
    setText(v);
    setOpen(true);
    setActive(-1);
    if (value) onChange('');
  };

  const onBlur = () => {
    close();
    // Typed an exact name ("Library", "ESB") and left without picking: take it.
    if (editing && text.trim()) {
      const p = exactPlace(places, text);
      if (p) {
        setEditing(false);
        onChange(p.id);
      }
    }
  };

  let i = -1;
  const renderOption = (o: Option) => {
    i += 1;
    const idx = i;
    const isActive = idx === active;
    const isChosen = o.kind === 'location' ? location!.value === value : o.place.id === value;
    return (
      <div
        key={o.kind === 'location' ? 'location' : o.place.id}
        id={optionId(idx)}
        role="option"
        aria-selected={isActive}
        aria-describedby={`${optionId(idx)}-sub`}
        className={`combo-option${isActive ? ' active' : ''}${o.kind === 'location' ? ' location' : ''}`}
        onMouseDown={(e) => e.preventDefault()} // keep focus in the input
        onClick={() => pick(o)}
        onMouseMove={() => active !== idx && setActive(idx)}
      >
        <span className="combo-tile" aria-hidden="true">
          {o.kind === 'location' ? <Pin size={20} /> : CATEGORY_ICON[o.place.category]}
        </span>
        {o.kind === 'location' ? (
          <span className="combo-text">
            <span className="combo-name">Use my location</span>
            {/* Shown, and read as the option's description, not its name. */}
            <span className="combo-sub" id={`${optionId(idx)}-sub`} aria-hidden="true">
              Start from where this phone's GPS puts you
            </span>
          </span>
        ) : (
          <span className="combo-text">
            <span className="combo-name">{o.place.name}</span>
            <span className="visually-hidden"> ({CATEGORY_LABEL[o.place.category]})</span>
            {o.aka && <span className="combo-aka"> Also called {o.aka}</span>}
            <span className="combo-sub" id={`${optionId(idx)}-sub`} aria-hidden="true">
              {cap(CATEGORY_LABEL[o.place.category])} · {STEP_FREE_SHORT[placeStepFree(o.place)]}
            </span>
          </span>
        )}
        {isChosen && (
          <span className="combo-check" aria-hidden="true">
            <Check size={18} />
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="field combo">
      <label id={ids.label} htmlFor={ids.input}>
        {label}
      </label>
      <p className="hint" id={ids.hint}>
        Type a name or a kind of place (dorm, gate, bus), then choose with the arrow keys and Enter. Escape clears.
      </p>
      <div className="combo-box">
        <span className="combo-search" aria-hidden="true">
          <Search size={20} />
        </span>
        <input
          ref={inputRef}
          id={ids.input}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={ids.list}
          aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
          aria-describedby={ids.hint}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={display}
          onChange={(e) => onType(e.target.value)}
          onKeyDown={onKeyDown}
          onClick={() => setOpen(true)}
          onBlur={onBlur}
        />
        {display ? (
          // Keyboard users clear with Escape (said in the hint); touch screen readers still reach it.
          <button
            type="button"
            className="combo-toggle combo-clear"
            tabIndex={-1}
            aria-label={`Clear ${label.toLowerCase()}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              inputRef.current?.focus();
              setEditing(true);
              setText('');
              setOpen(true);
              setActive(-1);
              if (value) onChange('');
            }}
          >
            <Close size={18} />
          </button>
        ) : (
        <button
          type="button"
          className="combo-toggle"
          tabIndex={-1}
          aria-label={`Show ${label.toLowerCase()} choices`}
          aria-expanded={expanded}
          aria-controls={ids.list}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            inputRef.current?.focus();
            if (open) close();
            else setOpen(true);
          }}
        >
          <Chevron size={16} />
        </button>
        )}
        <div role="listbox" id={ids.list} aria-labelledby={ids.label} className="combo-list" hidden={!expanded}>
          {location && renderOption({ kind: 'location' })}
          {groups.map((g) => (
            <div role="group" key={g.category} aria-labelledby={`${base}-g-${g.category}`}>
              <div role="presentation" id={`${base}-g-${g.category}`} className="combo-group">
                {g.label}
              </div>
              {g.matches.map((m) => renderOption({ kind: 'place', place: m.place, ...(m.via === 'aka' && m.aka ? { aka: m.aka } : {}) }))}
            </div>
          ))}
        </div>
        {open && count === 0 && (
          <p className="combo-empty">
            No places match “{query.trim()}”. Try part of a name, or a kind of place such as dorm, gate or bus.
          </p>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {announce}
      </p>
    </div>
  );
}
