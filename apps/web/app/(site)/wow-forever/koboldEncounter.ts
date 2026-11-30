import styles from "./warcraft.module.css";

const media = "/media/images/wow-forever";
export const koboldSprite = `${media}/kobold-miner-v1.webp`;
export const koboldDefeatSprite = `${media}/kobold-miner-defeat-v1.webp`;

export const defenderSprites = new Map([
  ["xypher wingbrow", `${media}/characters/xypher-duel-v1.webp`],
  ["eve everlast", `${media}/characters/eve-bear-duel-v1.webp`],
  ["theron bahndoso", `${media}/characters/theron-duel-v1.webp`],
  ["gunnhilde bronzebelly", `${media}/characters/gunnhilde-duel-v1.webp`],
  ["victoria visconti", `${media}/characters/victoria-duel-v1.webp`],
  ["cerenia shadethorn", `${media}/characters/cerenia-duel-v1.webp`],
  ["xikar lionmaine", `${media}/characters/xikar-duel-v1.webp`],
]);

type Point = { x: number; y: number };
type Animate = (element: HTMLElement, frames: Keyframe[], duration: number) => Promise<Animation>;

export function koboldLane(stage: DOMRect, doorstep: Point, size: number, height: number) {
  const top = Math.max(0, -stage.top) + 8;
  const bottom = Math.min(stage.height, innerHeight - stage.top) - 8;
  if (stage.width < 520 || bottom - top < height) return;
  const low = 12;
  const high = stage.width - size - 12;
  const defender = Math.max(low, Math.min(high, doorstep.x));
  const direction = defender - low > high - defender ? -1 : 1;
  const edge = direction > 0 ? high : low;
  const enemy = defender + direction * Math.min(248, Math.abs(edge - defender) - 75);
  const y = Math.min(Math.max(top, doorstep.y), bottom - height);
  return { direction, edge, enemy, y, low, high };
}

type Encounter = {
  actor: HTMLElement;
  kobold: HTMLElement;
  bolt: HTMLElement;
  lane: NonNullable<ReturnType<typeof koboldLane>>;
  size: number;
  height: number;
  className: string;
  color: string;
  defenderSprite: string;
  travelSprite: string;
  animate: Animate;
  cleanup: () => void;
  depart: () => Promise<void>;
  walkTo: (to: Point, facing: number) => Promise<void>;
  place: (at: Point, facing: number) => void;
};

export async function playKoboldEncounter({
  actor, kobold, bolt, lane, size, height, className, color, defenderSprite, travelSprite, animate, cleanup, depart, walkTo, place,
}: Encounter) {
  const { direction, edge, enemy, y, low, high } = lane;
  const mage = className === "mage";
  const hunter = className === "hunter";
  const ranged = mage || hunter || className === "shaman";
  const rogue = className === "rogue";
  const block = className === "paladin" || className === "warrior";
  const paladin = className === "paladin";
  const bear = className === "druid";
  const ground = y + height * .973;
  const stage = actor.parentElement!;
  const wave = stage.appendChild(document.createElement("span"));
  const second = kobold.cloneNode(false) as HTMLElement;
  stage.appendChild(second);
  wave.className = styles.koboldShockwave;
  wave.setAttribute("aria-hidden", "true");
  wave.style.setProperty("--shock-color", color);
  const limit = (x: number) => Math.min(high, Math.max(low, x));
  const at = (x: number, top: number, facing: number) => `translate(${x}px,${top}px) scaleX(${facing})`;
  const fighter = (x: number, facing = direction, lift = 0) => at(x, y - lift, facing);
  kobold.hidden = false;
  const foeSize = kobold.offsetWidth;
  const foeY = ground - kobold.offsetHeight * .973;
  const foe = (x: number, facing = -direction, lift = 0) => at(x + (size - foeSize) / 2, foeY - lift, facing);
  const enemyPose = (frame: number) => `${frame % 4 * 100 / 3}% ${frame < 4 ? 0 : 100}%`;
  const combatPose = (frame: number) => `${frame % 2 * 100}% ${frame < 2 ? 0 : 100}%`;
  const pose = (element: HTMLElement, frame: number) => {
    element.style.backgroundPosition = element.hasAttribute("data-turn-kobold") && !element.hasAttribute("data-turn-defeat")
      ? enemyPose(frame) : combatPose(frame);
  };
  const hold = (element: HTMLElement, duration: number) => animate(element, [{ opacity: 1 }, { opacity: 1 }], duration);
  const settle = async (duration: number) => {
    await hold(kobold, duration);
    cleanup();
  };
  const shock = (x: number, top: number, tint: string, scale: number, duration: number) => {
    wave.style.setProperty("--shock-color", tint);
    const anchor = `translate(${x}px,${top}px) translate(-50%,-50%)`;
    return animate(wave, [
      { transform: `${anchor} scale(.16)`, opacity: 0 },
      { transform: `${anchor} scale(${scale * .44})`, opacity: .96, offset: .22 },
      { transform: `${anchor} scale(${scale})`, opacity: 0 },
    ], duration);
  };
  const march = async (unit: HTMLElement, from: number, to: number, facing: number, duration: number, entering = false) => {
    const frames = Array.from({ length: Math.max(4, Math.round(duration / 100)) }, (_, i) => ({
      backgroundPosition: enemyPose(i % 4), easing: "steps(1, end)",
    }));
    await Promise.all([
      animate(unit, [
        { transform: foe(from, facing), opacity: entering ? 0 : 1 },
        { transform: foe(from + (to - from) * .18, facing), opacity: 1, offset: .18 },
        { transform: foe(to, facing), opacity: 1 },
      ], duration),
      animate(unit, frames, duration),
    ]);
    unit.style.transform = foe(to, facing);
    cleanup();
  };
  const go = (from: number, to: number, facing: number, duration: number, entering = false) =>
    march(kobold, from, to, facing, duration, entering);

  let enemyX = enemy;
  let heroX = limit(enemy - direction * (ranged ? 110 : 76));
  let facing = direction;

  async function bringInSecond() {
    const entry = direction > 0 ? low : high;
    const position = limit(heroX - direction * 90);
    second.style.backgroundImage = `url(${koboldSprite})`;
    second.style.transform = foe(entry, direction);
    second.hidden = false;
    await march(second, entry, position, direction, 1150, true);
    pose(second, 4);
    return position;
  }

  async function runAround(targetX: number, retreat: number) {
    const travelFacing = Math.sign(retreat - heroX) || facing;
    place({ x: heroX, y }, facing);
    actor.removeAttribute("data-turn-combat");
    actor.style.backgroundImage = `url(${travelSprite})`;
    const aroundKobold = { x: targetX, y: y - 24 };
    await walkTo(aroundKobold, travelFacing);
    place(aroundKobold, travelFacing);
    cleanup();
    await walkTo({ x: retreat, y }, -travelFacing);
    heroX = retreat;
    actor.style.backgroundImage = `url(${defenderSprite})`;
    actor.setAttribute("data-turn-combat", "");
    actor.style.transform = fighter(heroX, -travelFacing);
    cleanup();
  }

  async function enemyAttack(heavy: boolean, attacker = kobold, from = enemyX, guard = block) {
    facing = Math.sign(from - heroX) || facing;
    const enemyFacing = -facing;
    const previousHeroX = heroX;
    const reach = Math.max(0, Math.abs(from - heroX) - 36);
    const lunge = limit(from + enemyFacing * Math.min(reach, heavy ? 53 : 29));
    heroX = limit(previousHeroX - facing * (guard ? 10 : heavy ? 42 : 23));
    pose(attacker, 4);
    pose(actor, 0);
    await animate(attacker, [
      { transform: foe(from, enemyFacing), filter: "brightness(1)" },
      { transform: foe(from, enemyFacing, heavy ? 5 : 0), filter: heavy ? "brightness(1.45) drop-shadow(0 0 13px #ff742a)" : "brightness(1.06)" },
    ], heavy ? 1050 : 720);
    pose(attacker, 5);
    await Promise.all([
      animate(attacker, [
        { transform: foe(from, enemyFacing) },
        { transform: foe(lunge, enemyFacing, heavy ? 13 : 3), offset: .45 },
        { transform: foe(lunge, enemyFacing) },
      ], heavy ? 590 : 480),
      animate(actor, [
        { transform: fighter(previousHeroX, facing), filter: "brightness(1)" },
        { transform: fighter(heroX, facing, guard ? 0 : 8), filter: heavy && !guard ? "brightness(1.45) sepia(.65)" : "brightness(1.16)", offset: .55 },
        { transform: fighter(heroX, facing), filter: "brightness(1)" },
      ], heavy ? 830 : 630),
      shock(lunge + size / 2, ground - 19, guard ? "#efc788" : heavy ? "#ff7436" : "#df9871", heavy ? 1.35 : .65, heavy ? 840 : 560),
    ]);
    actor.style.transform = fighter(heroX, facing);
    attacker.style.transform = foe(lunge, enemyFacing);
    pose(attacker, 7);
    cleanup();
    await settle(heavy ? 625 : 410);
    return lunge;
  }

  async function counter(power: "quick" | "strong" | "finisher", target = kobold, targetX = enemyX) {
    const finisher = power === "finisher";
    const strong = power !== "quick";
    facing = Math.sign(targetX - heroX) || direction;
    if (rogue && power === "strong") {
      const flank = limit(targetX + facing * 64);
      if (Math.abs(flank - targetX) >= 42) {
        await animate(actor, [
          { transform: fighter(heroX, facing), opacity: 1 },
          { transform: fighter(targetX, facing, 13), opacity: .2, offset: .47 },
          { transform: fighter(flank, -facing), opacity: 1 },
        ], 800);
        heroX = flank;
        facing *= -1;
        actor.style.transform = fighter(heroX, facing);
        cleanup();
      }
    }

    const approach = limit(targetX - facing * (ranged ? (finisher ? 153 : 120) : 64));
    pose(actor, 1);
    await animate(actor, [
      { transform: fighter(heroX, facing), filter: "brightness(1)" },
      { transform: fighter(approach, facing, bear ? 9 : 4), filter: `brightness(${finisher ? 1.65 : 1.15}) drop-shadow(0 0 ${finisher ? 19 : 3}px ${color})`, offset: .68 },
      { transform: fighter(approach, facing), filter: `brightness(${finisher ? 1.8 : 1.05}) drop-shadow(0 0 ${finisher ? 22 : 3}px ${color})` },
    ], finisher ? 1450 : strong ? 900 : 580);
    heroX = approach;
    actor.style.transform = fighter(heroX, facing);
    cleanup();

    pose(actor, 2);
    bolt.hidden = false;
    const fx = limit(targetX) + size / 2;
    const fy = ground - foeSize * .5;
    const hit = `translate(${fx - bolt.offsetWidth / 2}px,${fy - bolt.offsetHeight / 2}px)`;
    const handX = heroX + size * (facing > 0 ? .72 : .28);
    const handY = y + height * .48;
    const aim = `translate(${handX}px,${handY - bolt.offsetHeight / 2}px) rotate(${Math.atan2(fy - handY, fx - handX)}rad)`;
    const flight = Math.max(0, Math.hypot(fx - handX, fy - handY) - bolt.offsetWidth / 2);
    const followThrough = limit(heroX + facing * (ranged ? 8 : bear ? 46 : 37));
    const sizeMultiplier = finisher ? 2.7 : strong ? 1.6 : 1;
    await Promise.all([
      animate(actor, [
        { transform: fighter(heroX, facing) },
        { transform: fighter(followThrough, facing, ranged ? 0 : finisher ? 18 : 7), offset: .62 },
        { transform: fighter(followThrough, facing) },
      ], finisher ? 570 : 410),
      animate(bolt, ranged ? [
        { transform: `${aim} scale(.5)`, opacity: 1 },
        { transform: `${aim} translateX(${flight}px) scale(${sizeMultiplier})`, opacity: 1 },
      ] : [
        { transform: `${hit} rotate(${-facing * 60}deg) scale(.25)`, opacity: 0 },
        { transform: `${hit} rotate(${facing * 34}deg) scale(${sizeMultiplier})`, opacity: 1 },
      ], finisher ? 570 : 410),
    ]);

    heroX = followThrough;
    actor.style.transform = fighter(heroX, facing);
    pose(actor, 3);
    pose(target, 6);
    cleanup();
    bolt.hidden = true;
    const knockedBack = limit(targetX + facing * (finisher ? 53 : strong ? 37 : 21));
    await Promise.all([
      shock(fx, fy, color, finisher ? 2.45 : strong ? 1.35 : .78, finisher ? 980 : 630),
      animate(target, [
        { transform: foe(targetX, -facing), filter: "brightness(1.85)" },
        { transform: foe(knockedBack, -facing, finisher ? 24 : strong ? 10 : 3), filter: "brightness(1.27)", offset: .46 },
        { transform: foe(knockedBack, -facing), filter: "brightness(1)" },
      ], finisher ? 810 : 560),
    ]);
    target.style.transform = foe(knockedBack, -facing);
    cleanup();
    return knockedBack;
  }

  async function defeat(units: HTMLElement[]) {
    for (const unit of units) {
      unit.style.backgroundImage = `url(${koboldDefeatSprite})`;
      unit.setAttribute("data-turn-defeat", "");
    }
    for (const [frame, duration] of [[0, 230], [1, 350], [2, 440], [3, 1900]]) {
      for (const unit of units) unit.style.backgroundPosition = combatPose(frame);
      await settle(duration);
    }
    await Promise.all(units.map(unit => animate(unit, [{ opacity: 1 }, { opacity: 0 }], 720)));
    for (const unit of units) unit.hidden = true;
    cleanup();
  }

  async function cast(spell: "frost" | "fire", target: HTMLElement, targetX: number, windup: number, finisher = false) {
    const tint = spell === "frost" ? "#8cdeff" : "#ffa44b";
    facing = Math.sign(targetX - heroX) || direction;
    actor.style.transform = fighter(heroX, facing);
    pose(actor, 1);
    await animate(actor, [{ filter: "brightness(1)" }, { filter: `brightness(1.55) drop-shadow(0 0 15px ${tint})` }], windup);
    pose(actor, 2);
    bolt.dataset.turnSpell = spell;
    bolt.hidden = false;
    const originX = heroX + size * (facing > 0 ? .78 : .22);
    const originY = y + height * .42;
    const destX = targetX + size / 2;
    const destY = ground - foeSize * .49;
    const angle = Math.atan2(destY - originY, destX - originX);
    const start = `translate(${originX}px,${originY - bolt.offsetHeight / 2}px) rotate(${angle}rad)`;
    const distance = Math.max(0, Math.hypot(destX - originX, destY - originY) - bolt.offsetWidth);
    await animate(bolt, [
      { transform: `${start} scale(.38)`, opacity: .8 },
      { transform: `${start} translateX(${distance * .28}px) scale(1)`, opacity: 1, offset: .26 },
      { transform: `${start} translateX(${distance}px) scale(${finisher ? 1.45 : 1})`, opacity: 1 },
    ], spell === "frost" ? 650 : 500);
    bolt.hidden = true;
    cleanup();
    pose(actor, 3);
    await Promise.all([
      shock(destX, destY, tint, finisher ? 1.55 : .85, 650),
      animate(target, [
        { transform: foe(targetX, -facing), filter: "brightness(1.55)" },
        { transform: foe(targetX, -facing, finisher ? 12 : 3), filter: spell === "frost" ? "brightness(1.25) saturate(.4)" : "brightness(1.2) sepia(.7)", offset: .42 },
        { transform: foe(targetX, -facing), filter: "brightness(1)" },
      ], 630),
    ]);
    cleanup();
  }

  async function mageFight() {
    await cast("frost", kobold, enemyX, 1050);
    pose(kobold, 7);
    const secondX = await bringInSecond();
    enemyX = await enemyAttack(true);
    facing = -direction;
    actor.style.transform = fighter(heroX, facing);
    pose(actor, 1);
    await hold(actor, 640);
    cleanup();
    const rearX = await enemyAttack(false, second, secondX, false);
    pose(actor, 2);
    await shock(heroX + size / 2, ground - 17, "#8cdeff", 2.4, 860);
    cleanup();
    await runAround(enemyX, limit(enemyX + direction * 245));
    await cast("fire", kobold, enemyX, 1390, true);
    await cast("frost", second, rearX, 1120, true);
  }

  async function classFight() {
    enemyX = await enemyAttack(false);
    enemyX = await counter("quick");
    const secondX = await bringInSecond();
    const chargeFrom = enemyX;
    enemyX = limit(heroX + direction * (ranged ? 84 : 71));
    await go(chargeFrom, enemyX, -direction, 740);
    enemyX = await enemyAttack(true);
    const rearX = await enemyAttack(true, second, secondX);

    // The shield, parry, shock, feint, and maul use the class combat poses.
    const comeback = paladin ? "ward" : block ? "parry" : ranged ? "thunder" : rogue ? "feint" : "roar";
    wave.dataset.koboldComeback = comeback;
    pose(actor, block ? 0 : 1);
    pose(kobold, 7);
    pose(second, 7);
    await Promise.all([
      shock(heroX + size / 2, ground - (block ? 57 : 21), color, block ? 1.75 : 2.2, 1040),
      animate(actor, [
        { transform: fighter(heroX, facing), filter: "brightness(1)" },
        { transform: fighter(heroX, facing, bear ? 6 : 0), filter: `brightness(1.55) drop-shadow(0 0 13px ${color})`, offset: .45 },
        { transform: fighter(heroX, facing), filter: "brightness(1)" },
      ], 1040),
    ]);
    cleanup();
    wave.removeAttribute("data-kobold-comeback");

    if (ranged) await runAround(enemyX, limit(enemyX + direction * 212));
    enemyX = await counter("strong");
    await counter("finisher", second, rearX);
  }

  async function hunterFight() {
    enemyX = await counter("quick");
    const secondX = await bringInSecond();
    const chargeFrom = enemyX;
    enemyX = limit(heroX + direction * 78);
    await go(chargeFrom, enemyX, -direction, 850);
    enemyX = await enemyAttack(true);
    const rearX = await enemyAttack(false, second, secondX, false);

    // Disengage past the attacker, turn, and draw the bow again.
    wave.dataset.koboldComeback = "feint";
    pose(actor, 0);
    await runAround(enemyX, limit(enemyX + direction * 230));
    wave.removeAttribute("data-kobold-comeback");
    enemyX = await counter("strong");
    enemyX = await counter("finisher", kobold, enemyX);
    await counter("finisher", second, rearX);
  }

  try {
    kobold.style.backgroundImage = `url(${koboldSprite})`;
    kobold.style.transform = foe(edge);
    await go(edge, enemyX, -direction, 1550, true);
    pose(kobold, 4);
    await settle(420);
    await depart();
    await walkTo({ x: heroX, y }, facing);
    actor.style.transform = fighter(heroX);
    actor.style.backgroundImage = `url(${defenderSprite})`;
    actor.toggleAttribute("data-turn-combat", true);
    pose(actor, 0);
    cleanup();

    if (mage) await mageFight();
    else if (hunter) await hunterFight();
    else await classFight();
    await defeat([kobold, second]);
    place({ x: heroX, y }, facing);
  } finally {
    second.remove();
    wave.remove();
  }
}

