// The same portrait is embedded in both standalone builds and reused in the video canvas.
const clerkImage = '/* CLERK PORTRAIT */';
const clerkPortrait = new Image();
clerkPortrait.src = clerkImage;

function drawClerk(context, x, y, width, height, time, talking = true) {
  if ((typeof digitalPeople!=="undefined" && digitalPeople.draw(context,x,y,width,height,true)) || !clerkPortrait.naturalWidth) return;
  const inset = Math.min(width, height) * .037;
  const ratio = Math.min((width - 2 * inset) / clerkPortrait.naturalWidth,
                         (height - 2 * inset) / clerkPortrait.naturalHeight);
  if (ratio <= 0) return;
  const portraitWidth = clerkPortrait.naturalWidth * ratio;
  const portraitHeight = clerkPortrait.naturalHeight * ratio;
  const left = x + (width - portraitWidth) / 2;
  const lift = talking ? Math.sin(time * 2.7) * inset * .18 : 0;
  const top = y + height - portraitHeight - inset - lift;

  context.save();
  context.shadowColor = '#10203959';
  context.shadowBlur = inset;
  context.shadowOffsetY = inset * .35;
  context.drawImage(clerkPortrait, left, top, portraitWidth, portraitHeight);
  context.restore();
}
