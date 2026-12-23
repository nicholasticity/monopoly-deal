// Doodle's words. Every word can come up for a person to draw; the ones with a
// doodle can also come up for a bot, which draws it stroke by stroke. A doodle is a
// list of strokes [colour, size, points] on the 1000 × 750 canvas (see rules.js).

const B = 0; // black
const GREY = 2;
const RED = 3;
const ORANGE = 4;
const YELLOW = 5;
const GREEN = 6;
const BLUE = 7;
const PURPLE = 8;
const BROWN = 9;
const PINK = 10;
const TEAL = 11;

// Shapes as flat point lists.
const pts = (...xy) => xy;
function ellipse(cx, cy, rx, ry, a0 = 0, a1 = Math.PI * 2, n = 32) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push(Math.round(cx + rx * Math.cos(a)), Math.round(cy + ry * Math.sin(a)));
  }
  return out;
}
const circle = (cx, cy, r, n) => ellipse(cx, cy, r, r, 0, Math.PI * 2, n);
const arc = (cx, cy, r, a0, a1, n = 20) => ellipse(cx, cy, r, r, a0, a1, n);
const rect = (x, y, w, h) => [x, y, x + w, y, x + w, y + h, x, y + h, x, y];
const deg = (d) => (d * Math.PI) / 180;
// Rays round a centre, as separate strokes.
const rays = (cx, cy, r0, r1, n, c = B, w = 1) =>
  Array.from({ length: n }, (_, i) => {
    const a = (Math.PI * 2 * i) / n;
    return [c, w, pts(Math.round(cx + r0 * Math.cos(a)), Math.round(cy + r0 * Math.sin(a)), Math.round(cx + r1 * Math.cos(a)), Math.round(cy + r1 * Math.sin(a)))];
  });
const s = (c, w, p) => [c, w, p];
// The classic heart curve, k units to one step of it.
const heartShape = (cx, cy, k, n = 40) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = (Math.PI * 2 * i) / n;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    return [Math.round(cx + k * x), Math.round(cy - k * y)];
  }).flat();

const DOODLES = {
  sun: [s(ORANGE, 2, circle(500, 375, 120)), ...rays(500, 375, 160, 250, 12, ORANGE, 1)],
  moon: [s(YELLOW, 1, [...arc(500, 375, 200, deg(60), deg(300), 30), ...arc(590, 375, 170, deg(250), deg(110), 30), 600, 548])],
  star: [s(YELLOW, 1, pts(500, 130, 560, 300, 740, 300, 595, 410, 650, 590, 500, 485, 350, 590, 405, 410, 260, 300, 440, 300, 500, 130))],
  house: [s(B, 1, rect(300, 360, 400, 300)), s(RED, 1, pts(270, 370, 500, 170, 730, 370)), s(BROWN, 1, rect(460, 520, 80, 140)), s(BLUE, 1, rect(340, 410, 80, 70)), s(BLUE, 1, rect(580, 410, 80, 70))],
  tree: [s(BROWN, 2, pts(500, 680, 500, 420)), s(GREEN, 1, circle(500, 300, 160)), s(GREEN, 1, circle(400, 360, 90)), s(GREEN, 1, circle(600, 360, 90))],
  fish: [s(TEAL, 1, ellipse(470, 375, 200, 110)), s(TEAL, 1, pts(660, 375, 800, 270, 800, 480, 660, 375)), s(B, 2, circle(370, 345, 12, 10)), s(B, 0, arc(470, 375, 120, deg(-40), deg(40), 10))],
  cat: [s(B, 1, circle(500, 400, 170)), s(B, 1, pts(360, 310, 380, 160, 460, 245)), s(B, 1, pts(540, 245, 620, 160, 640, 310)), s(GREEN, 2, circle(440, 380, 14, 10)), s(GREEN, 2, circle(560, 380, 14, 10)), s(PINK, 1, pts(485, 440, 515, 440, 500, 460, 485, 440)), s(B, 0, pts(470, 455, 330, 430)), s(B, 0, pts(470, 465, 330, 480)), s(B, 0, pts(530, 455, 670, 430)), s(B, 0, pts(530, 465, 670, 480))],
  heart: [s(RED, 2, heartShape(500, 360, 13))],
  car: [s(RED, 1, pts(200, 480, 200, 380, 320, 380, 380, 290, 620, 290, 690, 380, 800, 390, 800, 480, 200, 480)), s(B, 2, circle(320, 490, 55)), s(B, 2, circle(680, 490, 55)), s(BLUE, 1, pts(400, 375, 440, 315, 495, 315, 495, 375, 400, 375)), s(BLUE, 1, pts(525, 375, 525, 315, 600, 315, 640, 375, 525, 375))],
  boat: [s(BROWN, 1, pts(250, 450, 750, 450, 670, 560, 330, 560, 250, 450)), s(B, 1, pts(500, 450, 500, 170)), s(RED, 1, pts(510, 180, 690, 420, 510, 420, 510, 180)), s(BLUE, 1, pts(150, 600, 250, 580, 350, 610, 450, 580, 550, 610, 650, 580, 750, 610, 850, 580))],
  apple: [s(RED, 2, [...arc(430, 410, 150, deg(100), deg(260), 18), ...arc(570, 410, 150, deg(-80), deg(80), 18), 404, 558]), s(BROWN, 2, pts(500, 270, 520, 180)), s(GREEN, 1, ellipse(580, 210, 60, 28, 0, Math.PI * 2, 16))],
  umbrella: [s(PURPLE, 1, [...arc(500, 380, 260, deg(180), deg(360), 30), 760, 380, 673, 350, 587, 380, 500, 350, 413, 380, 327, 350, 240, 380]), s(B, 1, pts(500, 380, 500, 600, ...arc(450, 600, 50, 0, Math.PI, 10)))],
  cup: [s(BROWN, 1, pts(350, 280, 380, 580, 600, 580, 630, 280, 350, 280)), s(BROWN, 1, arc(640, 420, 70, deg(-80), deg(80), 14)), s(GREY, 0, pts(440, 250, 460, 200, 440, 150)), s(GREY, 0, pts(540, 250, 560, 200, 540, 150))],
  key: [s(YELLOW, 2, circle(330, 375, 90)), s(YELLOW, 2, pts(420, 375, 760, 375)), s(YELLOW, 2, pts(680, 375, 680, 450)), s(YELLOW, 2, pts(740, 375, 740, 440))],
  clock: [s(B, 2, circle(500, 375, 230)), s(B, 2, pts(500, 375, 500, 220)), s(B, 2, pts(500, 375, 610, 430)), ...rays(500, 375, 195, 220, 12, B, 0)],
  flower: [s(GREEN, 2, pts(500, 400, 500, 700)), s(GREEN, 1, ellipse(570, 600, 60, 25, 0, Math.PI * 2, 14)), s(YELLOW, 2, circle(500, 300, 50)), ...[0, 60, 120, 180, 240, 300].map((d) => s(PINK, 1, ellipse(500 + 110 * Math.cos(deg(d)), 300 + 110 * Math.sin(deg(d)), 55, 55, 0, Math.PI * 2, 16)))],
  balloon: [s(RED, 2, ellipse(500, 300, 140, 170)), s(RED, 1, pts(485, 470, 515, 470, 500, 490, 485, 470)), s(B, 0, pts(500, 490, 470, 560, 530, 620, 480, 700))],
  ladder: [s(BROWN, 2, pts(400, 120, 400, 680)), s(BROWN, 2, pts(600, 120, 600, 680)), ...[180, 280, 380, 480, 580].map((y) => s(BROWN, 2, pts(400, y, 600, y)))],
  snowman: [s(B, 1, circle(500, 560, 140)), s(B, 1, circle(500, 330, 100)), s(B, 1, circle(500, 160, 70)), s(ORANGE, 2, pts(500, 165, 570, 180, 500, 185)), s(B, 2, circle(475, 145, 8, 8)), s(B, 2, circle(525, 145, 8, 8)), s(BROWN, 1, pts(400, 320, 260, 240)), s(BROWN, 1, pts(600, 320, 740, 240))],
  cloud: [s(BLUE, 1, [...arc(330, 420, 80, deg(90), deg(270), 14), ...arc(430, 320, 110, deg(190), deg(340), 16), ...arc(590, 310, 100, deg(200), deg(350), 16), ...arc(680, 410, 90, deg(270), deg(450), 14), 330, 500])],
  eye: [s(B, 1, [...arc(500, 600, 330, deg(220), deg(320), 24), ...arc(500, 150, 330, deg(40), deg(140), 24)]), s(BLUE, 2, circle(500, 375, 75)), s(B, 2, circle(500, 375, 25, 12))],
  glasses: [s(B, 2, circle(360, 380, 110)), s(B, 2, circle(640, 380, 110)), s(B, 2, arc(500, 395, 45, deg(200), deg(340), 10)), s(B, 2, pts(250, 360, 150, 320)), s(B, 2, pts(750, 360, 850, 320))],
  kite: [s(RED, 1, pts(500, 120, 650, 320, 500, 520, 350, 320, 500, 120)), s(RED, 0, pts(500, 120, 500, 520)), s(RED, 0, pts(350, 320, 650, 320)), s(B, 0, pts(500, 520, 450, 590, 540, 640, 470, 710))],
  mountain: [s(GREY, 2, pts(120, 640, 400, 200, 560, 450, 680, 300, 900, 640, 120, 640)), s(B, 1, pts(330, 310, 400, 200, 470, 310, 430, 290, 400, 320, 370, 290, 330, 310))],
  pizza: [s(ORANGE, 2, pts(500, 640, 260, 200, 740, 200, 500, 640)), s(BROWN, 2, arc(500, 820, 640, deg(248), deg(292), 16)), s(RED, 2, circle(450, 290, 30, 12)), s(RED, 2, circle(560, 320, 30, 12)), s(RED, 2, circle(500, 440, 30, 12))],
  rainbow: [s(RED, 2, arc(500, 600, 340, deg(180), deg(360), 30)), s(ORANGE, 2, arc(500, 600, 300, deg(180), deg(360), 30)), s(YELLOW, 2, arc(500, 600, 260, deg(180), deg(360), 30)), s(GREEN, 2, arc(500, 600, 220, deg(180), deg(360), 30)), s(BLUE, 2, arc(500, 600, 180, deg(180), deg(360), 30)), s(PURPLE, 2, arc(500, 600, 140, deg(180), deg(360), 30))],
  rocket: [s(GREY, 1, pts(500, 100, 590, 230, 590, 520, 410, 520, 410, 230, 500, 100)), s(BLUE, 2, circle(500, 300, 40)), s(RED, 1, pts(410, 420, 330, 560, 410, 520)), s(RED, 1, pts(590, 420, 670, 560, 590, 520)), s(ORANGE, 2, pts(440, 540, 470, 650, 500, 580, 530, 660, 560, 540))],
  spider: [s(B, 2, circle(500, 400, 80)), s(B, 2, circle(500, 290, 45)), ...[-1, 1].flatMap((side) => [340, 380, 420, 460].map((y, i) => s(B, 1, pts(500 + side * 60, 400 + (i - 1.5) * 30, 500 + side * 180, y - 60, 500 + side * 260, y + 40))))],
  'ice cream': [s(BROWN, 1, pts(400, 380, 500, 680, 600, 380, 400, 380)), s(BROWN, 0, pts(430, 450, 570, 450)), s(BROWN, 0, pts(460, 540, 540, 540)), s(PINK, 2, [...arc(500, 340, 120, deg(170), deg(370), 24), 400, 380])],
  envelope: [s(B, 1, rect(250, 220, 500, 320)), s(B, 1, pts(250, 220, 500, 400, 750, 220))],
  lightbulb: [s(YELLOW, 2, [...arc(500, 300, 150, deg(130), deg(410), 30), 560, 500, 440, 500, 404, 415]), s(GREY, 2, rect(440, 500, 120, 70)), ...rays(500, 300, 190, 250, 8, YELLOW, 0)],
  bell: [s(YELLOW, 2, [...pts(300, 560, 360, 480, 360, 320), ...arc(500, 320, 140, deg(180), deg(360), 20), ...pts(640, 480, 700, 560, 300, 560)]), s(YELLOW, 2, circle(500, 600, 35, 14)), s(BROWN, 1, pts(500, 180, 500, 130))],
  candle: [s(RED, 2, rect(440, 300, 120, 340)), s(B, 0, pts(500, 300, 500, 260)), s(ORANGE, 2, pts(500, 160, 540, 230, 500, 265, 460, 230, 500, 160))],
  door: [s(BROWN, 2, rect(360, 130, 280, 520)), s(YELLOW, 2, circle(600, 400, 15, 10))],
  banana: [s(YELLOW, 2, [...arc(450, 200, 330, deg(30), deg(130), 24), ...arc(450, 120, 340, deg(122), deg(38), 24)]), s(BROWN, 2, pts(700, 360, 730, 330))],
  snake: [s(GREEN, 2, pts(180, 520, 260, 440, 340, 520, 420, 440, 500, 520, 580, 440, 660, 520, 740, 440)), s(GREEN, 2, circle(780, 420, 45, 14)), s(RED, 1, pts(825, 420, 870, 410, 890, 390)), s(B, 2, circle(790, 405, 8, 8))],
  hat: [s(B, 2, pts(220, 560, 780, 560)), s(B, 2, pts(340, 560, 360, 250, 640, 250, 660, 560)), s(RED, 2, pts(352, 470, 648, 470))],
  bicycle: [s(B, 2, circle(300, 500, 120)), s(B, 2, circle(700, 500, 120)), s(RED, 2, pts(300, 500, 440, 330, 640, 330, 700, 500)), s(RED, 2, pts(440, 330, 500, 500, 640, 330)), s(RED, 2, pts(500, 500, 300, 500)), s(B, 2, pts(420, 300, 470, 300)), s(B, 2, pts(640, 330, 610, 260, 660, 250))],
  butterfly: [s(B, 2, pts(500, 230, 500, 540)), s(PURPLE, 1, pts(500, 300, 320, 180, 260, 340, 500, 380)), s(PURPLE, 1, pts(500, 300, 680, 180, 740, 340, 500, 380)), s(PINK, 1, pts(500, 400, 340, 420, 360, 560, 500, 450)), s(PINK, 1, pts(500, 400, 660, 420, 640, 560, 500, 450)), s(B, 0, pts(500, 230, 450, 150)), s(B, 0, pts(500, 230, 550, 150))],
  guitar: [s(BROWN, 2, circle(420, 470, 140)), s(BROWN, 2, circle(530, 340, 100)), s(B, 2, circle(450, 450, 35, 12)), s(BROWN, 2, pts(560, 310, 800, 120)), s(GREY, 0, pts(390, 490, 790, 130))],
  sandwich: [s(BROWN, 2, pts(220, 300, 780, 300, 760, 340, 240, 340, 220, 300)), s(GREEN, 2, pts(230, 360, 300, 380, 370, 355, 440, 380, 510, 355, 580, 380, 650, 355, 720, 380, 770, 360)), s(RED, 2, pts(240, 400, 760, 400)), s(BROWN, 2, pts(240, 430, 760, 430, 780, 480, 220, 480, 240, 430))],
  carrot: [s(ORANGE, 2, pts(470, 250, 530, 250, 510, 640, 490, 640, 470, 250)), s(GREEN, 2, pts(500, 250, 440, 140)), s(GREEN, 2, pts(500, 250, 500, 120)), s(GREEN, 2, pts(500, 250, 560, 140)), s(BROWN, 0, pts(480, 360, 505, 360)), s(BROWN, 0, pts(495, 460, 515, 460))],
  bridge: [s(GREY, 2, pts(100, 420, 900, 420)), s(GREY, 2, arc(500, 650, 300, deg(200), deg(340), 24)), ...[260, 380, 500, 620, 740].map((x) => s(GREY, 1, pts(x, 420, x, 520))), s(BLUE, 1, pts(100, 620, 200, 600, 300, 630, 400, 600, 500, 630, 600, 600, 700, 630, 800, 600, 900, 620))],
  castle: [s(GREY, 2, pts(250, 650, 250, 300, 300, 300, 300, 350, 350, 350, 350, 300, 400, 300, 400, 400, 600, 400, 600, 300, 650, 300, 650, 350, 700, 350, 700, 300, 750, 300, 750, 650, 250, 650)), s(BROWN, 2, [...pts(450, 650, 450, 540), ...arc(500, 540, 50, deg(180), deg(360), 10), ...pts(550, 650)]), s(RED, 1, pts(500, 400, 500, 220, 580, 250, 500, 280))],
  phone: [s(B, 2, rect(390, 140, 220, 440)), s(BLUE, 1, rect(415, 190, 170, 320)), s(B, 2, circle(500, 545, 15, 10))],
  pencil: [s(YELLOW, 2, pts(250, 500, 650, 220, 720, 320, 320, 600, 250, 500)), s(B, 2, pts(250, 500, 200, 650, 320, 600)), s(PINK, 2, pts(650, 220, 700, 185, 770, 285, 720, 320))],
  turtle: [s(GREEN, 2, [...arc(480, 460, 200, deg(180), deg(360), 24), 280, 460]), s(GREEN, 1, circle(730, 420, 55)), s(GREEN, 1, pts(340, 460, 330, 540)), s(GREEN, 1, pts(600, 460, 610, 540)), s(GREEN, 1, pts(280, 450, 230, 470)), s(B, 2, circle(745, 405, 8, 8))],
  ghost: [s(GREY, 1, [...pts(340, 600, 340, 330), ...arc(500, 330, 160, deg(180), deg(360), 20), ...pts(660, 600, 607, 560, 553, 600, 500, 560, 447, 600, 393, 560, 340, 600)]), s(B, 2, circle(450, 330, 18, 10)), s(B, 2, circle(550, 330, 18, 10)), s(B, 1, ellipse(500, 420, 30, 40, 0, Math.PI * 2, 14))],
  anchor: [s(B, 2, circle(500, 180, 40)), s(B, 2, pts(500, 220, 500, 620)), s(B, 2, pts(400, 300, 600, 300)), s(B, 2, arc(500, 470, 170, deg(10), deg(170), 24)), s(B, 2, pts(330, 500, 300, 440)), s(B, 2, pts(670, 500, 700, 440))],
};

// Every word; DOODLES adds a drawing to some.
const PLAIN = [
  'airplane', 'alligator', 'ambulance', 'angel', 'ant', 'arrow', 'astronaut', 'axe', 'backpack', 'ball', 'bandage', 'barn',
  'basket', 'bat', 'bathtub', 'beach', 'bear', 'bed', 'bee', 'bird', 'birthday cake', 'blanket', 'book', 'bone', 'bottle',
  'bow', 'bowl', 'box', 'brain', 'bread', 'broom', 'bubble', 'bucket', 'bus', 'cactus', 'camera', 'camel', 'campfire',
  'candy', 'cannon', 'castle', 'caterpillar', 'chair', 'cheese', 'cherry', 'chicken', 'chimney', 'circus', 'clown', 'comb',
  'cookie', 'cow', 'crab', 'crayon', 'crocodile', 'crown', 'cupcake', 'deer', 'desert', 'diamond', 'dinosaur', 'dog', 'dolphin',
  'donut', 'dragon', 'drum', 'duck', 'ear', 'egg', 'elephant', 'engine', 'feather', 'fence', 'fire', 'fireworks', 'flag',
  'flashlight', 'football', 'fork', 'fox', 'frog', 'garden', 'giraffe', 'gift', 'grapes', 'hammer', 'hamburger', 'hand',
  'helicopter', 'hippo', 'honey', 'horse', 'hospital', 'hot dog', 'igloo', 'island', 'jacket', 'jellyfish', 'kangaroo',
  'king', 'kitchen', 'knife', 'koala', 'ladybug', 'lamp', 'leaf', 'lemon', 'library', 'lighthouse', 'lion', 'lizard',
  'lock', 'lollipop', 'magnet', 'map', 'mermaid', 'microphone', 'monkey', 'mouse', 'mushroom', 'nest', 'necklace', 'nose',
  'octopus', 'owl', 'paintbrush', 'palm tree', 'panda', 'parachute', 'parrot', 'peanut', 'pear', 'penguin', 'piano', 'pig',
  'pillow', 'pineapple', 'pirate', 'planet', 'popcorn', 'potato', 'present', 'pumpkin', 'puzzle', 'queen', 'rabbit',
  'radio', 'robot', 'roller coaster', 'sailboat', 'saw', 'scarf', 'scissors', 'shark', 'sheep', 'shell', 'ship', 'shoe',
  'skateboard', 'skeleton', 'sled', 'smile', 'snail', 'sock', 'spoon', 'squirrel', 'stairs', 'starfish', 'strawberry',
  'submarine', 'suitcase', 'sunflower', 'swing', 'sword', 'table', 'teapot', 'teddy bear', 'telescope', 'tent', 'tiger',
  'toaster', 'toothbrush', 'tornado', 'tractor', 'traffic light', 'train', 'treasure', 'trophy', 'truck', 'trumpet',
  'unicorn', 'vase', 'violin', 'volcano', 'waterfall', 'watermelon', 'whale', 'wheel', 'windmill', 'witch', 'wizard',
  'worm', 'zebra',
];

// More everyday things, animals, food, places and jobs: easy to draw, fine for all ages.
const MORE = [
  'abacus', 'acorn', 'action figure', 'airport', 'alarm clock', 'alien', 'anvil', 'apple pie', 'apple tree', 'apron',
  'aquarium', 'archery', 'arm', 'armadillo', 'armchair', 'artist', 'asteroid', 'athlete', 'avocado', 'baboon', 'baby',
  'bacon', 'bagel', 'baguette', 'baker', 'bakery', 'ballerina', 'bamboo', 'banjo', 'barbecue', 'barber', 'barcode',
  'baseball', 'baseball bat', 'baseball cap', 'basketball', 'bass drum', 'battery', 'beach ball', 'beach towel',
  'beach umbrella', 'beard', 'beaver', 'beehive', 'beetle', 'belly button', 'belt', 'bench', 'bigfoot', 'bird feeder',
  'birdhouse', 'birthday candle', 'bison', 'black hole', 'blackboard', 'blossom', 'blueberry', 'board game', 'bookcase',
  'boomerang', 'boot', 'boulder', 'bow and arrow', 'bow tie', 'bowling', 'bowling ball', 'boxing glove', 'bracelet',
  'braid', 'branch', 'brick', 'bride', 'broccoli', 'brownie', 'bubble wand', 'bubbles', 'bucket and spade', 'buffalo',
  'builder', 'building blocks', 'bull', 'bulldog', 'bulldozer', 'bunk bed', 'bunny', 'burrito', 'bus stop', 'bush',
  'cabbage', 'cabin', 'cable car', 'calculator', 'calendar', 'candy cane', 'canoe', 'cantaloupe', 'cape', 'captain',
  'carnival', 'carousel', 'cave', 'caveman', 'ceiling fan', 'cello', 'centaur', 'chalk', 'chameleon', 'chandelier',
  'checkmark', 'cheetah', 'chef', 'chef hat', 'chess', 'chess piece', 'chick', 'chicken coop', 'chin', 'chips',
  'chocolate', 'christmas tree', 'church', 'clam', 'cliff', 'coat', 'coat hanger', 'cobra', 'coconut', 'coffee',
  'coffee mug', 'comet', 'compass', 'computer', 'confetti', 'constellation', 'convertible', 'cookie jar', 'coral',
  'corn', 'corn dog', 'costume', 'cottage', 'cotton candy', 'couch', 'cowboy', 'cowboy hat', 'cradle', 'crane',
  'crescent moon', 'crib', 'cricket', 'croissant', 'crow', 'crystal ball', 'cucumber', 'curtain', 'cyclops', 'cymbals',
  'daisy', 'dancer', 'dandelion', 'dartboard', 'deck chair', 'dentist', 'desk', 'desk lamp', 'detective', 'dice',
  'dictionary', 'diploma', 'dishwasher', 'diving board', 'diving mask', 'doctor', 'dog house', 'doll', 'dollhouse',
  'domino', 'donkey', 'doorbell', 'dragonfly', 'drawer', 'dream catcher', 'dress', 'drill', 'drum set', 'drumstick',
  'duckling', 'dumbbell', 'dump truck', 'dumpling', 'eagle', 'earmuffs', 'earring', 'easter egg', 'eggplant', 'elbow',
  'elf', 'eraser', 'exclamation mark', 'eyebrow', 'face', 'factory', 'fairy', 'fairy wings', 'fan', 'farm', 'farmer',
  'faucet', 'fern', 'ferris wheel', 'finger', 'fingerprint', 'finish line', 'fire station', 'fire truck', 'firefighter',
  'firefly', 'fireplace', 'fishbowl', 'fisherman', 'fishing boat', 'fishing net', 'fishing rod', 'fist', 'flagpole',
  'flamingo', 'flip flops', 'flower pot', 'flute', 'fly', 'flying broom', 'flying saucer', 'foot', 'footprint',
  'forest', 'forklift', 'fossil', 'fountain', 'french fries', 'fried egg', 'frisbee', 'fruit salad', 'frying pan',
  'funnel', 'galaxy', 'garage', 'garbage truck', 'garden gnome', 'gardener', 'gas station', 'genie', 'giant',
  'gift box', 'gingerbread house', 'gingerbread man', 'glacier', 'glass', 'globe', 'glove', 'gnome', 'go kart', 'goat',
  'goblin', 'goldfish', 'golf', 'golf ball', 'golf cart', 'gong', 'goose', 'gorilla', 'graduation cap', 'grandma',
  'grandpa', 'grass', 'grasshopper', 'greenhouse', 'griffin', 'gymnast', 'hair', 'hairbrush', 'hairdryer', 'hammock',
  'hamster', 'handprint', 'hard hat', 'harmonica', 'harp', 'haunted house', 'hay bale', 'haystack', 'headphones',
  'hedgehog', 'hen', 'heron', 'high heels', 'highlighter', 'hill', 'hockey stick', 'hoodie', 'horn', 'hose',
  'hot air balloon', 'hot chocolate', 'hotel', 'hourglass', 'hula hoop', 'hummingbird', 'hut', 'ice cream truck',
  'ice cube', 'ice rink', 'ice skate', 'iceberg', 'icicle', 'iron', 'jack in the box', 'jack o lantern', 'jail', 'jam',
  'jar', 'jeans', 'jeep', 'jet ski', 'jigsaw puzzle', 'joystick', 'juggler', 'jukebox', 'jump rope', 'jungle', 'kayak',
  'ketchup', 'kettle', 'keyboard', 'kitten', 'kiwi', 'knee', 'knight', 'lab coat', 'lake', 'lamb', 'lantern', 'laptop',
  'lasagna', 'lava', 'lawn mower', 'leg', 'leopard', 'lettuce', 'lifeguard', 'light switch', 'lightning',
  'lightning bolt', 'lily', 'limousine', 'lips', 'lipstick', 'llama', 'lobster', 'locker', 'log', 'lunchbox',
  'magic carpet', 'magic trick', 'magic wand', 'magician', 'magnifying glass', 'mailbox', 'mango', 'maple leaf',
  'maracas', 'marble', 'marker', 'marshmallow', 'mask', 'maze', 'meatball', 'medal', 'melon', 'mermaid tail',
  'merry go round', 'message in a bottle', 'meteor', 'microscope', 'microwave', 'milk', 'milkshake', 'mirror', 'mitten',
  'moose', 'mop', 'motorcycle', 'mousetrap', 'mouth', 'muffin', 'mummy', 'muscle', 'museum', 'music box', 'music note',
  'mustache', 'nachos', 'nail', 'neck', 'necktie', 'needle', 'ninja', 'noodles', 'notebook', 'nurse', 'nut and bolt',
  'oak tree', 'ocean', 'ogre', 'olive', 'omelet', 'onion', 'orange', 'ornament', 'ostrich', 'otter', 'oven', 'oyster',
  'padlock', 'paint roller', 'painter', 'pajamas', 'palace', 'pan', 'pancake', 'paper', 'paper airplane', 'paper boat',
  'paper clip', 'park', 'party hat', 'pasta', 'peace sign', 'peach', 'peacock', 'peanut butter', 'pearl', 'pebble',
  'pegasus', 'pelican', 'pencil case', 'pencil sharpener', 'pepper', 'perfume', 'phoenix', 'photo frame', 'pickaxe',
  'pickle', 'pickup truck', 'picnic basket', 'picnic table', 'pie', 'pier', 'pigeon', 'piggy bank', 'pilot', 'pinata',
  'pine cone', 'pine tree', 'ping pong', 'pinwheel', 'pirate ship', 'pitchfork', 'pizza slice', 'plant pot', 'plate',
  'play dough', 'playground', 'playing cards', 'pliers', 'plug', 'podium', 'pogo stick', 'polar bear', 'police car',
  'police officer', 'pond', 'pony', 'ponytail', 'poodle', 'popsicle', 'porcupine', 'pot', 'potion', 'pretzel', 'prince',
  'princess', 'puddle', 'pumpkin patch', 'pumpkin pie', 'punching bag', 'puppet', 'puppy', 'purse', 'puzzle piece',
  'pyramid', 'question mark', 'raccoon', 'race car', 'raft', 'rain', 'rain boots', 'rain cloud', 'raincoat', 'rake',
  'raspberry', 'rat', 'rattle', 'record player', 'referee', 'reindeer', 'remote control', 'rhino', 'ring', 'river',
  'road sign', 'robe', 'robot dog', 'rock', 'rocket ship', 'rocking chair', 'rocking horse', 'roller skates',
  'rolling pin', 'rooster', 'rope', 'rose', 'rowboat', 'rubber duck', 'rug', 'ruler', 'safe', 'sailor', 'salmon',
  'sandal', 'sandbox', 'sandcastle', 'santa hat', 'satellite', 'saturn', 'sausage', 'saxophone', 'scarecrow', 'school',
  'school bus', 'scientist', 'scooter', 'scorpion', 'screw', 'screwdriver', 'scuba diver', 'sea monster', 'sea turtle',
  'seagull', 'seahorse', 'seal', 'seashell', 'seaweed', 'see saw', 'shed', 'shelf', 'shipwreck', 'shirt',
  'shooting star', 'shorts', 'shovel', 'shower', 'shrimp', 'singer', 'sink', 'ski', 'skier', 'skirt', 'skull', 'skunk',
  'sky', 'skydiver', 'skyscraper', 'sleigh', 'slide', 'slingshot', 'slipper', 'sloth', 'smiley face', 'sneaker',
  'sneeze', 'snow', 'snow angel', 'snow globe', 'snowball', 'snowflake', 'snowmobile', 'soap', 'soccer ball', 'sofa',
  'solar system', 'sombrero', 'soup', 'space station', 'spaceship', 'spacesuit', 'spade', 'spaghetti', 'sparkler',
  'spatula', 'speaker', 'speech bubble', 'speedboat', 'spinning top', 'spiral', 'sponge', 'sports car', 'spotlight',
  'sprinkler', 'squid', 'stadium', 'stamp', 'stapler', 'steak', 'steam train', 'steering wheel', 'stepladder',
  'sticker', 'stingray', 'stocking', 'stool', 'stop sign', 'stopwatch', 'storm', 'stove', 'stuffed animal', 'subway',
  'sundae', 'sunglasses', 'sunrise', 'sunscreen', 'sunset', 'superhero', 'surfboard', 'surfer', 'surfing', 'sushi',
  'swan', 'sweater', 'swimmer', 'swimming pool', 'swimsuit', 'swing set', 'swordfish', 'taco', 'tadpole', 'tambourine',
  'tape measure', 'target', 'taxi', 'teacher', 'teacup', 'teeth', 'telephone', 'television', 'temple', 'tennis ball',
  'tennis racket', 'test tube', 'textbook', 'thermometer', 'thumb', 'thumbs up', 'tiara', 'tic tac toe', 'time machine',
  'tire', 'toad', 'toast', 'toe', 'toilet', 'toilet paper', 'tomato', 'tongs', 'tongue', 'toolbox', 'tooth',
  'toothpaste', 'top hat', 'tortoise', 'toucan', 'tow truck', 'towel', 'tower', 'toy box', 'toy car', 'toy soldier',
  'traffic cone', 'train set', 'train station', 'trampoline', 'trash can', 'tray', 'treasure chest', 'treasure map',
  'tree house', 'tree stump', 'triangle', 'tricycle', 'troll', 'trombone', 'tuba', 'tugboat', 'tulip', 'turkey',
  'tuxedo', 'ufo', 'ukulele', 'unicorn horn', 'unicycle', 'vacuum cleaner', 'valentine', 'vampire', 'van', 'vest',
  'video game', 'viking', 'vine', 'volleyball', 'waffle', 'wagon', 'waiter', 'wallet', 'walrus', 'washing machine',
  'watch', 'watering can', 'wave', 'wheelbarrow', 'whisk', 'whistle', 'whiteboard', 'wig', 'window', 'wink', 'wishbone',
  'wizard hat', 'wolf', 'woodpecker', 'wreath', 'wrench', 'xylophone', 'yacht', 'yawn', 'yeti', 'yo yo', 'yoga mat',
  'zigzag', 'zipper', 'zombie', 'zoo', 'zucchini',
];

// Bot doodles live in DOODLES as [colour, size, points]; here they become strokes.
const asStrokes = (list) => list.map(([c, w, p]) => ({ c, w, p: p.flat() }));

export const WORDS = [...new Set([...Object.keys(DOODLES), ...PLAIN, ...MORE])].map((word) => ({ word, doodle: DOODLES[word] ? asStrokes(DOODLES[word]) : null }));
