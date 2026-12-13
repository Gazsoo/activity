<script lang="ts">
  import type { Component } from 'svelte';
  import ArrowCounterClockwise from 'phosphor-svelte/lib/ArrowCounterClockwise';
  import ArrowLeft from 'phosphor-svelte/lib/ArrowLeft';
  import ArrowRight from 'phosphor-svelte/lib/ArrowRight';
  import ArrowsClockwise from 'phosphor-svelte/lib/ArrowsClockwise';
  import Barricade from 'phosphor-svelte/lib/Barricade';
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import ChalkboardSimple from 'phosphor-svelte/lib/ChalkboardSimple';
  import ChatsCircle from 'phosphor-svelte/lib/ChatsCircle';
  import CheckCircle from 'phosphor-svelte/lib/CheckCircle';
  import Crown from 'phosphor-svelte/lib/Crown';
  import DeviceMobile from 'phosphor-svelte/lib/DeviceMobile';
  import Devices from 'phosphor-svelte/lib/Devices';
  import DiceFive from 'phosphor-svelte/lib/DiceFive';
  import Eraser from 'phosphor-svelte/lib/Eraser';
  import Eye from 'phosphor-svelte/lib/Eye';
  import EyeSlash from 'phosphor-svelte/lib/EyeSlash';
  import Fire from 'phosphor-svelte/lib/Fire';
  import GearSix from 'phosphor-svelte/lib/GearSix';
  import Handshake from 'phosphor-svelte/lib/Handshake';
  import HandWaving from 'phosphor-svelte/lib/HandWaving';
  import HourglassMedium from 'phosphor-svelte/lib/HourglassMedium';
  import House from 'phosphor-svelte/lib/House';
  import Info from 'phosphor-svelte/lib/Info';
  import Lightning from 'phosphor-svelte/lib/Lightning';
  import Palette from 'phosphor-svelte/lib/Palette';
  import Pause from 'phosphor-svelte/lib/Pause';
  import PencilLine from 'phosphor-svelte/lib/PencilLine';
  import PersonArmsSpread from 'phosphor-svelte/lib/PersonArmsSpread';
  import Play from 'phosphor-svelte/lib/Play';
  import Plus from 'phosphor-svelte/lib/Plus';
  import RocketLaunch from 'phosphor-svelte/lib/RocketLaunch';
  import ScribbleLoop from 'phosphor-svelte/lib/ScribbleLoop';
  import ShieldWarning from 'phosphor-svelte/lib/ShieldWarning';
  import Sparkle from 'phosphor-svelte/lib/Sparkle';
  import SpeakerHigh from 'phosphor-svelte/lib/SpeakerHigh';
  import SpeakerSlash from 'phosphor-svelte/lib/SpeakerSlash';
  import Sword from 'phosphor-svelte/lib/Sword';
  import Television from 'phosphor-svelte/lib/Television';
  import Timer from 'phosphor-svelte/lib/Timer';
  import Trash from 'phosphor-svelte/lib/Trash';
  import Trophy from 'phosphor-svelte/lib/Trophy';
  import UsersThree from 'phosphor-svelte/lib/UsersThree';
  import Warning from 'phosphor-svelte/lib/Warning';
  import Wind from 'phosphor-svelte/lib/Wind';
  import X from 'phosphor-svelte/lib/X';
  import XCircle from 'phosphor-svelte/lib/XCircle';

  type IconWeight = 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone';

  interface Props {
    name: string;
    size?: number;
    weight?: IconWeight;
    color?: string;
    class?: string;
  }

  let {
    name,
    size = 18,
    weight = 'duotone',
    color = 'currentColor',
    class: className = '',
  }: Props = $props();

  const ICONS: Record<string, Component<Record<string, unknown>>> = {
    'eye-slash': EyeSlash,
    eye: Eye,
    eraser: Eraser,
    wind: Wind,
    'scribble-loop': ScribbleLoop,
    chats: ChatsCircle,
    statue: PersonArmsSpread,
    'shield-warning': ShieldWarning,
    sword: Sword,
    draw: PencilLine,
    explain: ChatsCircle,
    mime: HandWaving,
    crown: Crown,
    gear: GearSix,
    undo: ArrowCounterClockwise,
    'arrow-right': ArrowRight,
    'arrow-left': ArrowLeft,
    refresh: ArrowsClockwise,
    play: Play,
    pause: Pause,
    check: CheckCircle,
    'x-circle': XCircle,
    trash: Trash,
    trophy: Trophy,
    fire: Fire,
    dice: DiceFive,
    lightning: Lightning,
    timer: Timer,
    'speaker-on': SpeakerHigh,
    'speaker-off': SpeakerSlash,
    phone: DeviceMobile,
    phones: Devices,
    whiteboard: ChalkboardSimple,
    tv: Television,
    barricade: Barricade,
    info: Info,
    'caret-down': CaretDown,
    'caret-right': CaretRight,
    home: House,
    palette: Palette,
    rocket: RocketLaunch,
    handshake: Handshake,
    hourglass: HourglassMedium,
    users: UsersThree,
    warning: Warning,
    plus: Plus,
    x: X,
    sparkle: Sparkle,
  };

  const IconComp = $derived(ICONS[name] ?? Sparkle);
</script>

<span class="app-icon {className}" aria-hidden="true">
  <IconComp {size} {weight} {color} />
</span>

<style>
  .app-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    vertical-align: middle;
    flex-shrink: 0;
    line-height: 1;
  }
</style>
