// Montaje aislado. Usa las etiquetas y propiedades literales de la declaración.
// No evalúa expresiones del expediente, no copia valores ni ejecuta manejadores.
import { Combobox as Combo } from "@base-ui/react";
import React, { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { nativeEngine } from "../lib/niza-native";
import { pointAt } from "../lib/live-ui";
import {
  targetName,
  targetList,
  isField,
  pointOnly,
  matchTargets,
  describeTarget,
  normalizeTarget,
} from "../lib/niza-targets";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { PredictiveInput } from "../components/predictive-input";
import { CameraButton } from "../components/camera-button";
import { CountryPhoneInput } from "../components/country-phone-input";
import { MedicationNameInput } from "../components/medication-search";
import { PatientDocumentField } from "../components/patient-document-field";
import { TitleSelect } from "../components/professional-title";
import { PrioritySwitch, PriorityEditField } from "../components/priority";
import { BudgetDecimalField } from "../components/budget-plan";
import { MoneyInput } from "../components/cash-register";
import { Select } from "../components/patient-profile-fields";
import { ReconnectCalendarButton } from "../components/next-controls";
import { AnamnesisButton } from "../components/anamnesis-dialog";
import {
  DictateDocumentButton,
  RewriteDocumentButton,
} from "../components/document-dictation";
import {
  InputGroupInput,
  InputGroupButton,
} from "../components/ui/input-group";
import {
  Combobox,
  ComboboxInput,
  ComboboxTrigger,
} from "../components/ui/combobox";
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerButton,
} from "../components/ui/message-scroller";
import {
  AlertDialogAction,
  AlertDialogCancel,
} from "../components/ui/alert-dialog";
import { DropdownMenuItem } from "../components/ui/dropdown-menu";
import {
  Accordion,
  AlertDialog,
  Collapsible,
  Dialog,
  DropdownMenu,
  HoverCard,
  Menubar,
  NavigationMenu,
  Popover,
  Select as SelectRoot,
  Tabs,
  Tooltip,
  ContextMenu,
  RadioGroup,
  Switch,
  Slider,
  ToggleGroup,
} from "radix-ui";

const controls = {
  Button,
  Input,
  Textarea,
  InputGroupInput,
  InputGroupButton,
  PredictiveInput,
  CameraButton,
  CountryPhoneInput,
  MedicationNameInput,
  PatientDocumentField,
  TitleSelect,
  PrioritySwitch,
  PriorityEditField,
  BudgetDecimalField,
  MoneyInput,
  Select,
  ReconnectCalendarButton,
  AnamnesisButton,
  DictateDocumentButton,
  RewriteDocumentButton,
};
const noop = () => {};
const example = {
  value: "",
  onPick: noop,
  onChange: noop,
  onToggle: noop,
  options: ["A", "B"],
  scale: 2,
  content: { motivo: "Prueba de interfaz" },
  patientId: 1,
  patientName: "Prueba",
  role: "titular",
};
function sample({ tag, props = {}, text, label, slot, owner, id }) {
  const child = slot
    ? h(
        slot === "a" ? "a" : slot === "span" ? "span" : "button",
        slot === "a" ? { href: "#" } : { role: "button" },
        text,
      )
    : text;
  const p = slot ? { ...props, asChild: true } : props;
  let node;
  if (tag === "option")
    return (
      <select>
        <option {...props}>{text}</option>
      </select>
    );
  if (tag === "summary")
    return (
      <details>
        <summary {...props}>{text}</summary>
      </details>
    );
  if (tag === "path")
    return (
      <svg width="60" height="40">
        <path d="M1,1 h50 v30 h-50 Z" {...props} />
      </svg>
    );
  if (tag === "Link" || tag === "a")
    return (
      <a href="#" {...props}>
        {text}
      </a>
    );
  if (tag === "input" || tag === "textarea" || tag === "select")
    node = h(tag, props);
  else if (/^[a-z]/.test(tag)) node = h(tag, props, text);
  else if (
    [
      "Button",
      "Input",
      "Textarea",
      "InputGroupButton",
      "InputGroupInput",
    ].includes(tag)
  )
    node = h(controls[tag], p, tag.endsWith("Button") ? child : undefined);
  else if (controls[tag]) {
    const args = { ...example, ...props };
    if (tag === "PriorityEditField")
      args.value = { on: true, note: "", remindDays: 1 };
    if (tag === "BudgetDecimalField" || tag === "MoneyInput") args.value = 0;
    if (tag !== "ReconnectCalendarButton") delete args.role;
    if (tag === "PredictiveInput") return <PredictiveInput {...props} />;
    node = h(controls[tag], args);
  } else if (tag === "AccordionPrimitive.Trigger")
    node = (
      <Accordion.Root type="single">
        <Accordion.Item value="one">
          <Accordion.Header>
            <Accordion.Trigger />
          </Accordion.Header>
        </Accordion.Item>
      </Accordion.Root>
    );
  else if (tag.endsWith("Cancel"))
    node = (
      <AlertDialog.Root open>
        <AlertDialog.Content>
          <AlertDialog.Title>Ensayo</AlertDialog.Title>
          <AlertDialog.Description>Acción</AlertDialog.Description>
          <AlertDialogCancel {...p}>{child}</AlertDialogCancel>
        </AlertDialog.Content>
      </AlertDialog.Root>
    );
  else if (tag.startsWith("AlertDialog"))
    node = (
      <AlertDialog.Root>
        {tag === "AlertDialogAction" ? (
          <AlertDialogAction {...p}>{child}</AlertDialogAction>
        ) : tag.endsWith("Action") ? (
          <AlertDialog.Action />
        ) : (
          <AlertDialog.Trigger {...p}>{child}</AlertDialog.Trigger>
        )}
      </AlertDialog.Root>
    );
  else if (tag.startsWith("Collapsible"))
    node = (
      <Collapsible.Root>
        <Collapsible.Trigger />
      </Collapsible.Root>
    );
  else if (tag === "ComboboxPrimitive.Item")
    node = (
      <Combobox open items={["Uno"]}>
        <ComboboxInput />
        <Combo.Portal>
          <Combo.Positioner>
            <Combo.Popup>
              <Combo.List>
                {(item) => (
                  <Combo.Item key={item} value={item} data-case={id}>
                    {item}
                  </Combo.Item>
                )}
              </Combo.List>
            </Combo.Popup>
          </Combo.Positioner>
        </Combo.Portal>
      </Combobox>
    );
  else if (tag.startsWith("Combobox"))
    node = (
      <Combobox>
        {tag.endsWith("Input") ? <ComboboxInput /> : <ComboboxTrigger />}
      </Combobox>
    );
  else if (tag.startsWith("MessageScroller"))
    node = (
      <MessageScrollerProvider>
        <MessageScroller>
          <MessageScrollerViewport style={{ height: 45, overflowY: "auto" }}>
            <MessageScrollerContent>
              <div style={{ height: 700 }} />
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton direction="start" />
        </MessageScroller>
      </MessageScrollerProvider>
    );
  else if (tag.startsWith("Tabs"))
    node = (
      <Tabs.Root>
        <Tabs.List>
          <Tabs.Trigger value="tab">{text}</Tabs.Trigger>
        </Tabs.List>
      </Tabs.Root>
    );
  else if (tag.startsWith("Tooltip"))
    node = (
      <Tooltip.Provider>
        <Tooltip.Root>
          <Tooltip.Trigger />
        </Tooltip.Root>
      </Tooltip.Provider>
    );
  else if (tag.startsWith("Dialog") || tag.startsWith("Sheet"))
    node = (
      <Dialog.Root>
        {tag.endsWith("Trigger") ? (
          <Dialog.Trigger />
        ) : (
          <Dialog.Close {...p}>{child}</Dialog.Close>
        )}
      </Dialog.Root>
    );
  else if (tag.startsWith("Popover"))
    node = (
      <Popover.Root>
        <Popover.Trigger {...p}>{child}</Popover.Trigger>
      </Popover.Root>
    );
  else if (tag.startsWith("HoverCard"))
    node = (
      <HoverCard.Root>
        <HoverCard.Trigger href="#" {...p}>
          {child}
        </HoverCard.Trigger>
      </HoverCard.Root>
    );
  else if (tag.startsWith("NavigationMenu"))
    node = (
      <NavigationMenu.Root>
        <NavigationMenu.List>
          <NavigationMenu.Item>
            <NavigationMenu.Trigger />
          </NavigationMenu.Item>
        </NavigationMenu.List>
      </NavigationMenu.Root>
    );
  else if (
    /^(SelectScroll|SelectPrimitive.Scroll|SelectPrimitive.Item)/.test(tag)
  ) {
    const up = tag.includes("Up");
    const arrow = up ? "select-scroll-up-button" : "select-scroll-down-button";
    node = (
      <SelectRoot.Root open defaultValue="10">
        <SelectRoot.Trigger>Lista</SelectRoot.Trigger>
        <SelectRoot.Content position="popper">
          {up && (
            <SelectRoot.ScrollUpButton data-slot={arrow}>
              ↑
            </SelectRoot.ScrollUpButton>
          )}
          <SelectRoot.Viewport
            style={{
              height: 110,
              maxHeight: 110,
              flex: "none",
              overflowY: "auto",
            }}
          >
            {Array.from({ length: 28 }, (_, i) => (
              <SelectRoot.Item key={i} value={String(i)}>
                <SelectRoot.ItemText>{i}</SelectRoot.ItemText>
              </SelectRoot.Item>
            ))}
          </SelectRoot.Viewport>
          {!up && (
            <SelectRoot.ScrollDownButton data-slot={arrow}>
              ↓
            </SelectRoot.ScrollDownButton>
          )}
        </SelectRoot.Content>
      </SelectRoot.Root>
    );
  } else if (tag === "SelectPrimitive.Trigger")
    node = (
      <SelectRoot.Root>
        <SelectRoot.Trigger />
      </SelectRoot.Root>
    );
  else if (tag === "RadioGroupPrimitive.Item")
    node = (
      <RadioGroup.Root>
        <RadioGroup.Item value="opcion" />
      </RadioGroup.Root>
    );
  else if (tag === "SliderPrimitive.Thumb")
    node = (
      <Slider.Root>
        <Slider.Thumb />
      </Slider.Root>
    );
  else if (tag === "SwitchPrimitive.Thumb")
    node = (
      <Switch.Root>
        <Switch.Thumb />
      </Switch.Root>
    );
  else if (tag === "ToggleGroupPrimitive.Item")
    node = (
      <ToggleGroup.Root type="single">
        <ToggleGroup.Item value="opcion" />
      </ToggleGroup.Root>
    );
  else if (/^(DropdownMenu|ContextMenu|Menubar)/.test(tag)) {
    const M = tag.startsWith("ContextMenu")
      ? ContextMenu
      : tag.startsWith("Menubar")
        ? Menubar
        : DropdownMenu;
    const item = tag.endsWith("SubTrigger") ? (
      <M.Sub>
        <M.SubTrigger />
      </M.Sub>
    ) : tag.endsWith("RadioItem") ? (
      <M.RadioGroup>
        <M.RadioItem value="opcion" />
      </M.RadioGroup>
    ) : tag.endsWith("CheckboxItem") ? (
      <M.CheckboxItem />
    ) : tag === "DropdownMenuItem" ? (
      <DropdownMenuItem {...p}>{child}</DropdownMenuItem>
    ) : (
      <M.Item />
    );
    const trigger = tag.endsWith("Trigger") && !tag.endsWith("SubTrigger");
    const inside = trigger ? (
      <M.Trigger
        {...p}
        data-slot={M === ContextMenu ? "context-menu-trigger" : undefined}
      >
        {child}
      </M.Trigger>
    ) : (
      <M.Content forceMount>{item}</M.Content>
    );
    node =
      M === Menubar ? (
        <M.Root>
          <M.Menu>{inside}</M.Menu>
        </M.Root>
      ) : (
        <M.Root modal={false}>{inside}</M.Root>
      );
  } else throw Error("Sin montaje para " + id);
  return label ? (
    <label>
      {label}
      {node}
    </label>
  ) : (
    node
  );
}
const mount = createRoot(document.getElementById("controls"));
window.probe = async (rows) => {
  let failure;
  class Boundary extends React.Component {
    state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    componentDidCatch(e) {
      failure = e.message;
    }
    render() {
      return this.state.failed ? null : this.props.children;
    }
  }
  function Case({ row }) {
    return sample(row);
  }
  flushSync(() =>
    mount.render(
      rows.map((r) => (
        <div
          key={r.id}
          data-case={r.id}
          data-testid={
            /\/(gpt-live-panel|use-niza-native|niza-control-guide)\./.test(r.id)
              ? "gpt-live-internal"
              : undefined
          }
        >
          <Boundary>
            <Case row={r} />
          </Boundary>
        </div>
      )),
    ),
  );
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  if (rows.length === 1) {
    for (const v of document.querySelectorAll(
      "[data-radix-select-viewport],[data-slot=message-scroller-viewport]",
    )) {
      v.scrollTop = 140;
      v.dispatchEvent(new Event("scroll"));
    }
    await new Promise((r) => setTimeout(r, 140));
  }
  const engine = nativeEngine({
    screen: () => ({ section: "Inicio" }),
    notice: noop,
    blocked: () => false,
    navigate: () => false,
    live() {
      throw Error("Live bloqueado");
    },
  });
  const results = [];
  try {
    await engine.hear("niza muestra los números", 1);
    const targets = targetList();
    const items = targets.map(describeTarget);
    const all = targetList({ includeDisabled: true });
    for (const row of rows) {
      const root = document.querySelector('[data-case="' + row.id + '"]');
      const actual = targets.filter((t) => {
        if (row.tag === "ComboboxPrimitive.Item")
          return t.matches("[role=option]") && t.dataset.case === row.id;
        if (!root.contains(t)) return false;
        if (row.tag === "SelectPrimitive.Item")
          return t.matches("[role=option]");
        if (/^(SelectScroll|SelectPrimitive.Scroll)/.test(row.tag))
          return (
            t.dataset.slot ===
            (row.tag.includes("Up")
              ? "select-scroll-up-button"
              : "select-scroll-down-button")
          );
        return true;
      });
      const names = [];
      let passed = 0,
        named = 0,
        duplicate = 0,
        unnamed = 0;
      for (const el of actual) {
        const n = targets.indexOf(el) + 1;
        const ok = await engine.hear(
          "niza señala el " + (isField(el) ? "campo " : "") + "número " + n,
          1,
        );
        if (ok && el.hasAttribute("data-niza-pointed")) passed++;
        const name = targetName(el);
        if (name) names.push(name);
        const spoken = normalizeTarget(name);
        if (!spoken || /\bdetente\b|^numero /.test(spoken)) {
          unnamed++;
          continue;
        }
        const type = isField(el) ? "campo" : "boton";
        const matches = matchTargets(items, spoken, type);
        if (matches.length > 1 && matches.some((t) => t.el === el)) {
          duplicate++;
          continue;
        }
        el.removeAttribute("data-niza-pointed");
        if (
          (await engine.hear("niza señala el " + type + " " + spoken, 1)) &&
          el.hasAttribute("data-niza-pointed")
        )
          named++;
      }
      const hidden = Array.from(
        root.querySelectorAll("input,button,textarea,select"),
      ).every((el) => !el.getClientRects().length || el.hidden);
      const expectedHidden = row.props?.hidden || row.input === "hidden";
      const disabled = all.find(
        (el) => root.contains(el) && el.matches(":disabled") && pointOnly(el),
      );
      if (disabled && !actual.length) pointAt(disabled);
      const status =
        disabled && !actual.length && disabled.hasAttribute("data-niza-pointed")
          ? "Deshabilitado"
          : actual.length &&
              passed === actual.length &&
              named + duplicate + unnamed === actual.length
            ? "Señalado"
            : !actual.length &&
                expectedHidden &&
                hidden &&
                root.querySelector("input,button,textarea,select")
              ? "Oculto"
              : "Revisar";
      results.push({
        id: row.id,
        status,
        targets: actual.length,
        passed,
        names,
        named,
        duplicate,
        unnamed,
        ...(status === "Revisar"
          ? {
              details:
                failure ||
                root.innerHTML.replace(/class="[^"]*"/g, "").slice(0, 190),
            }
          : {}),
      });
    }
  } finally {
    engine.dispose();
    flushSync(() => mount.render(null));
  }
  return results;
};
