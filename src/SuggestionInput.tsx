import { Children, isValidElement, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'list'> & {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  ref?: Ref<HTMLInputElement>;
};
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();

/** A styled alternative to datalist; typed values and existing selection callbacks stay unchanged. */
export function SuggestionInput({ value, onValueChange, children, ref, onFocus, onBlur, onKeyDown, ...props }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const list = useRef<HTMLSpanElement>(null);
  const options = Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ value?: string; children?: ReactNode }>(child) || child.props.value == null) return [];
    return [{ value: String(child.props.value), detail: child.props.children }];
  }).filter(option => normalize(option.value).includes(normalize(value))).slice(0, 30);
  const visible = open && !props.disabled && !props.readOnly && options.length > 0;
  useEffect(() => {
    if (visible && active >= 0) list.current?.querySelectorAll('[role="option"]')[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, visible]);
  function choose(next: string) {
    setOpen(false);
    setActive(-1);
    onValueChange(next);
  }
  return <span className="suggestion-input" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <input {...props} ref={ref} value={value} autoComplete="off" role="combobox" aria-autocomplete="list"
      aria-expanded={visible} aria-controls={visible ? id : undefined}
      aria-activedescendant={visible && active >= 0 && options[active] ? `${id}-${active}` : undefined}
      onFocus={event => { setOpen(true); onFocus?.(event); }} onBlur={onBlur}
      onChange={event => { setOpen(true); setActive(-1); onValueChange(event.target.value); }}
      onKeyDown={event => {
        onKeyDown?.(event);
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
        else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length) {
          event.preventDefault(); setOpen(true);
          setActive(index => event.key === 'ArrowDown' ? (index + 1) % options.length : (index <= 0 ? options.length - 1 : index - 1));
        } else if (event.key === 'Enter' && visible && active >= 0 && options[active]) {
          event.preventDefault(); choose(options[active].value);
        }
      }} />
    {visible && <span ref={list} className="suggestion-options" id={id} role="listbox">
      {options.map((option, index) => <button type="button" role="option" id={`${id}-${index}`} key={`${option.value}-${index}`}
        aria-selected={active === index} onMouseDown={event => event.preventDefault()}
        onClick={() => choose(option.value)}>
        <strong>{option.value}</strong>{option.detail && <small>{option.detail}</small>}
      </button>)}
    </span>}
  </span>;
}
