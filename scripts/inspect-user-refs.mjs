import fs from 'fs';

const html = `
<!DOCTYPE html>
<html>
<head>
<style>
body { background: #121212; color: #fff; font-family: sans-serif; padding: 20px; }
.row { display: flex; gap: 20px; margin-bottom: 30px; align-items: center; }
.box { border: 1px solid #333; padding: 10px; background: #1e1e1e; border-radius: 8px; text-align: center; }
img { image-rendering: pixelated; }
</style>
</head>
<body>
<h1>User Uploaded Reference Images</h1>
<div class="row">
  <div class="box"><h3>1: Tag / Device</h3><img src="muse_ref_1_tag.png" width="150" /><br>46x45</div>
  <div class="box"><h3>2: Stack of Docs</h3><img src="muse_ref_2_docs.png" width="150" /><br>58x61</div>
  <div class="box"><h3>3: Lightbulb Lit</h3><img src="muse_ref_3_bulb_lit.png" width="150" /><br>52x42</div>
  <div class="box"><h3>4: Lightbulb Unlit</h3><img src="muse_ref_4_bulb_unlit.png" width="150" /><br>69x70</div>
</div>
</body>
</html>
`;
fs.writeFileSync('C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/inspect_user_refs.html', html);
console.log('inspect_user_refs.html written');
