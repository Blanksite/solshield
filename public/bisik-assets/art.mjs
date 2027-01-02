// Draw the pixel mascot at its native resolution so it stays crisp at small sizes.
export function draw(canvas) {
  const ctx = canvas.getContext("2d");
  const rect = (x, y, w, h, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  const star = (x, y, c, s = 1) => {
    rect(x - s, y - 4 * s, 2 * s, 8 * s, c);
    rect(x - 4 * s, y - s, 8 * s, 2 * s, c);
    rect(x - 2 * s, y - 2 * s, 4 * s, 4 * s, c);
    rect(x - s, y - s, 2 * s, 2 * s, "#fff");
  };
  const rim = "#4934b0",
    violet = "#6652df",
    light = "#a39afa",
    ice = "#dad7ff";
  for (let i = 0; i < 19; i++) {
    const h = [1, 2, 3, 2, 5, 7, 3, 5, 10, 14, 8, 4, 7, 12, 17, 10, 6, 4, 2][i];
    for (const x of [19 + i * 5, 276 - i * 5]) rect(x, 36 - h, 3, h * 2, i > 6 ? "#c8c4ff" : "#dddafa");
  }
  star(82, 13, light);
  star(206, 50, light);
  star(98, 54, "#ffb33e");
  star(120, 9, "#9888fd");
  star(225, 16, "#ffb33e");
  star(58, 49, ice);
  star(249, 41, ice);
  rect(131, 66, 34, 2, "#dfdffc");
  rect(126, 65, 44, 2, "#dfdffc");
  function sprite(x, y, rows, pal, size = 2) {
    rows.forEach((row, j) =>
      [...row].forEach((char, i) => {
        if (pal[char]) rect(x + i * size, y + j * size, size, size, pal[char]);
      }),
    );
  }
  sprite(
    115,
    5,
    [
      "..........##########..........",
      ".......###wwwwwwwwww###.......",
      ".....##wwwwwwwwwwwwwwww##.....",
      "....#wwwlllllllwwwwwwwwww#....",
      "...#wwlllwwwwwwwwwwwwwwwww#...",
      "..#wwllwwwwwwwwwwwwwwwwwwww#..",
      "..#wlwwwwwwwwwwwwwwwwwwwwlw#..",
      ".#wlwwwwwwwwwwwwwwwwwwwwwllw#.",
      ".#wwwwwwwwwwwwwwwwwwwwwwwwlw#.",
      "#lwwwwwwv############vwwwwlll#",
      "#lwwwwv##dddddddddddd##vwwlll#",
      "#lwwwv#dddddddddddddddd#vwlll#",
      "#lwww#dddddddddddddddddd#wlll#",
      "#lwww#ddddwwddddddwwdddd#wlll#",
      "#lwww#ddddwwddddddwwdddd#wlll#",
      "#llww#ddddwwddddddwwdddd#wllv#",
      "#llww#ddddllddddddlllddd#wllv#",
      "#lllwv#dpppddddddddpppd#vlllv#",
      "#vllwwv##dddddddddddd##vlllvv#",
      "#vlllwwwv####ww######vlllllvv#",
      ".#vllllwwww#wwww#lllllllllvv#.",
      ".#vvlllllll#wwwl#llllllllvvv#.",
      ".#vvvvvllll#wwwl#llllllvvvvv#.",
      ".#vvv###vl#wwwwl##llv###vvv#..",
      ".#vv#www##wwwwwwll#v#www#vv#..",
      "#vv#wwwwl#wwwwwwll##lwwww#vv#.",
      "#vv#lwwll#llwwwlll##llwwl#vv#.",
      "###.#lll#v#llllll#vv#lll#.###.",
      ".....###.##########..###......",
    ],
    { "#": rim, v: violet, w: "#fff", l: "#cbc9ff", p: "#ff91b6", d: "#282060" },
  );
  sprite(
    167,
    2,
    [
      "..#############..",
      ".#wwwwwwwwwwwww#.",
      "#wwwwwwwwwwwwwww#",
      "#wwwwwwwwwwwwwww#",
      "#ww##ww##ww##www#",
      "#ww##ww##ww##www#",
      "#wwwwwwwwwwwwwww#",
      ".#wwwwwwwwwwwww#.",
      "..##www########..",
      "...#ww#..........",
      "...#w#...........",
      "...##............",
    ],
    { "#": violet, w: "#fff" },
  );
}
