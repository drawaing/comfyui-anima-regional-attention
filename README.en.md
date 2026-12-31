# Anima Regional Attention (ComfyUI)

[한국어](README.md)

**Anima Regional Attention** is a custom node that helps you place several characters in one image with Anima models in ComfyUI, and keep them apart. It is the ComfyUI version of [anima-regional-attention](https://github.com/drawaing/anima-regional-attention) for Forge Neo.

A plain prompt can draw several characters too, but it reaches its limits when each one needs a different LoRA, or a look and an action of their own. This node applies separate prompts and LoRAs to parts of the image.

Main features:

- **A tab per character:** write the prompt and choose the LoRAs of A, B… separately. No tags such as `<rgn>` to remember.
- **Regional LoRAs:** a different LoRA for every character, with less mixing of looks and clothes.
- **Boxes and masks:** drag boxes or paint the places right inside the node.
- **Auto boxes and auto mask:** finds the people in a picture and makes the boxes or the mask for you.
- **Natural interaction:** the characters are drawn together in one pass, so scenes where they touch work too.
- **Waiting list for LoRAs:** keep several LoRAs ready and swap them by dragging.
- **Trigger word and outfit buttons:** put a LoRA's words into the prompt, or take them out, with one click.
- **Prompts from pictures:** drop a picture made with ComfyUI or Forge, see its common and character prompts separately and insert what you need.

![Saber and Frieren](images/lora.webp)

## When to use it

Anima draws simple scenes with two people quite well from a prompt alone, so not every group picture needs this node. It helps most with:

- **Different character LoRAs:** a LoRA normally affects the whole image, so two or more of them can mix looks and clothes.
- **Different actions:** decide who does what, for example who brushes whose hair.
- **Complex layouts:** overlapping poses or height differences that a simple left/right split cannot express.

## Install

Run this in `ComfyUI/custom_nodes` and restart ComfyUI.

```text
git clone https://github.com/drawaing/comfyui-anima-regional-attention
```

The **Auto** button needs the Python package `ultralytics`. ComfyUI Manager installs it together with this node. Otherwise run `pip install ultralytics` with the Python that ComfyUI uses. Everything else works without it.

The nodes are in the **Anima Regional** menu. They are shown in Korean if ComfyUI is set to Korean, otherwise in English.

The node is **made for Anima models** and does not work with others such as SDXL.

With [LoRA Manager](https://github.com/willmiao/ComfyUI-Lora-Manager) installed you can choose LoRAs by their thumbnails. Without it, type their names.

## The nodes

There are five in **Anima Regional** in the node menu. Only **Anima Regional Attention** is needed to draw several characters; the others are already connected in the example workflow.

### Anima Regional Attention

<img src="images/en/node_regional.webp" width="340" alt="Anima Regional Attention">

The main node: a prompt, LoRAs and a place of its own for every character.

- **Top:** set the places with boxes or a mask.
- **Tabs A, B:** choose a character and write its prompt.
- **Bottom:** choose the LoRAs of that character.
- **Goes:** between the model and the KSampler. See [Basic use](#basic-use).

### Anima Regional Detailer Link

<img src="images/en/node_detailer.webp" width="373" alt="Anima Regional Detailer Link">

Uses the prompt and LoRAs of the character at that place for face fix and inpaint too, so that a redrawn face does not mix with another character.

- **`use_prompts`:** off applies only the LoRAs.
- **Goes:** before Impact Pack's FaceDetailer or Detailer. See [Face fix and inpaint](#face-fix-and-inpaint).

### Forge Noise (er_sde)

<img src="images/en/node_noise.webp" width="373" alt="Forge Noise (er_sde)">

Uses the same noise as Forge, so the same seed and settings give nearly the same picture as there. It only affects the er_sde sampler and is optional.

- **Goes:** between the model and **Anima Regional Attention**

### Anima Hires Size

<img src="images/en/node_hires.webp" width="373" alt="Anima Hires Size">

Enlarges with an upscale model, to a multiple of 64 like Forge's Hires. fix.

- **`scale`:** how many times larger. The default is 1.5.
- **Goes:** between VAE Decode and the VAE Encode for hires

### Anima Buttons

<img src="images/en/node_buttons.webp" width="373" alt="Anima Buttons">

Runs hires and the face fix in the example workflow. Each button is described under [Example workflow](#example-workflow).

- **Goes:** nowhere, it is not connected. It looks for the nodes of the example workflow, so it does not work in others.

## Example workflow

A workflow with everything connected is included: picture, hires, face fix and inpaint. Open **Templates** in ComfyUI and choose **Extensions → comfyui-anima-regional-attention** at the bottom of the list on the left. The titles in it are Korean; its note has a short English part.

![Example workflow](images/en/workflow.webp)

| Needs | For |
|---|---|
| [LoRA Manager](https://github.com/willmiao/ComfyUI-Lora-Manager) | Style LoRAs |
| [Impact Pack](https://github.com/ltdrdata/ComfyUI-Impact-Pack) | Face fix and inpaint |
| [Impact Subpack](https://github.com/ltdrdata/ComfyUI-Impact-Subpack) | Finding faces, only when the face fix is on |

First choose your own model, text encoder, VAE and upscaler. After that, continue with the buttons.

| Button | What it does |
|---|---|
| **✨ Hires of the last picture** | Enlarges the last picture 1.5 times with the seed and prompts it was made with |
| **Face fix** | Draws the faces once more after hires. Off at first; choose a face model before switching it on. |
| **Hires every time** | Every run goes on to hires |
| **🖌️ Inpaint this picture** | Hands the hires result to the inpaint part. **🖌️ Get the last picture** takes the newest result. |
| **▶ Redraw the painted part** | Redraws only what you painted in the mask editor. With an empty inpaint prompt it uses the common prompt and that of the character there. |
| **📋 Get prompt** | Writes the common prompt and that of the painted character into the inpaint box, so that you change only what you need |
| **🖌️ Inpaint again** | Hands the inpainted picture back to the inpaint part, to go on with another place. |
| **✨ Hires of this picture** | Enlarges the inpainted picture |

Greyed-out nodes are switched off; the buttons run just the parts they need. Without Subpack the node that finds faces is marked red, but everything else works as long as the face fix stays off.

## Basic use

### 1. Connect the node

Put **Anima Regional Attention** between the model and the KSampler.

![Connections](images/en/ui_connect.webp)

| Connection | What it is |
|---|---|
| `model` | The model, after your style LoRAs if you use any |
| `clip` | The text encoder |
| `positive` | The same positive prompt that goes to the KSampler |
| `mask_image` | Optional: a coloured mask from another program |
| output `MODEL` | Goes to `model` of the KSampler |

The positive and negative prompts stay connected to the KSampler as before. If you have a second KSampler for a hires pass, connect the same `MODEL` to it.

### 2. Write the prompts

- **Common prompt:** style, number of people, composition, background and shared actions go into the prompt node connected to `positive`.
- **Character prompts:** press the **A** and **B** tabs and write the looks, clothes, expression and action of each character.

A tab only chooses which character you edit. Every tab that is **On** is used for the picture. **+ Character** adds up to six.

Drag the small bar under the prompt box to enlarge it; double-click it for the usual size. **Fold** hides the LoRA lists and gives their space to the prompt box.

## Places with boxes

The picture uses **whichever is selected, Boxes or Mask**. Switching does not delete the other one.

| | Boxes | Mask |
|---|---|---|
| **Shape** | One rectangle per character | Any |
| **Overlaps** | Go to the box in front | Go to the painted colour |
| **Good for** | Simple scenes, such as standing side by side | Poses that touch or overlap, such as a hug or a piggyback ride |

![Boxes](images/en/ui_box.webp)

*Three equal boxes made with Split 3*

- **Auto:** finds the people in the picture behind and puts a box on each. See [Auto boxes and auto mask](#auto-boxes-and-auto-mask).
- **Split 2, Split 3:** equal boxes. Characters left over keep their text but are switched off.
- **↔ Row / ↕ Column:** turns boxes that are side by side into boxes above each other, and back.
- **Move and resize:** drag a box, or one of its edges. Drag on an empty spot to draw the box of the open tab anew.
- **Overlaps:** the box in front gets them. **To front** changes the order.
- **Delete:** choose a box or a tab and press Delete.
- **Undo:** Ctrl+Z.

## Places with a mask

Bodies that are entangled cannot be divided with rectangles. Press **Mask** and paint in the colour of the open tab. `⛶` fills the screen, which makes painting easier.

![Mask](images/en/ui_mask.webp)

*Painting in the enlarged view*

| Colour | Red | Blue | Green | Yellow | Cyan | Purple |
|---|---|---|---|---|---|---|
| **Character** | A | B | C | D | E | F |

- **Auto:** finds the people in the picture behind and paints them.
- **Eraser:** switch on **Eraser**, or paint with Shift or the right mouse button.
- **Brush size:** the wheel over the picture, or the slider.
- **Fill from boxes:** paints the current boxes, as a start.
- **Another picture:** connect a picture painted in these colours to `mask_image`. It is then used instead of what you painted in the node.

### Tips for masks

- **Faces and bodies:** paint generously, so that faces, hair and bodies do not lie on an edge.
- **Contact:** leave hands that touch and the space between two characters empty, so that they can join naturally. Only the common prompt applies there.
- **Match the prompt:** also write in the common prompt who is where and whose head is higher. If the mask and the text disagree, characters easily swap places.

## Auto boxes and auto mask

**Auto**, under Boxes or Mask, finds the people in the picture behind and makes their places. It is handy when you like the layout of a picture and want new ones with the same places.

![Auto boxes and auto mask](images/auto.webp)

*Left: auto boxes. Right: auto mask*

1. Make a picture, or drop one of yours on the node.
2. Press **Boxes** or **Mask**, then **Auto**.
3. Drag or paint what is not quite right. Ctrl+Z takes it all back.

- **Order:** A, B, C from left to right, up to 6 people.
- **Your characters:** prompts and LoRAs stay as they are. More people get empty tabs. With fewer, the tabs left over keep their text but are switched off.
- **Which one?** Boxes for people standing side by side, the mask for tangled poses such as a hug or a piggyback ride. Tangled arms and legs are only roughly divided, so touch them up where it matters.
- **Time:** about 0.5 s for boxes and 1.5 s for a mask on an RTX 3060, and a few seconds more the first time. It works while a picture is being made, too.
- **Models:** fetched by themselves the first time and kept in `ComfyUI/models/anima_regional`: 96 MB for boxes, 174 MB with the mask. Sources and licenses are in [MODELS.md](MODELS.md).

## LoRAs

![LoRAs and the waiting list](images/en/ui_lora.webp)

*Saber is used for A, Fern is on the waiting list*

**+ LoRA** opens the picker of LoRA Manager. What you choose goes to the **waiting list**, and so does what LoRA Manager sends to this node. **LoRAs on the waiting list are not used for the picture.**

- **Replace:** drag a LoRA from the waiting list onto a tab or a box. The old one goes back to the waiting list.
- **Replace only one:** drop it on a LoRA in use.
- **Add:** drop it on **Drop here to add**, which appears above the list while you drag.
- **Take out:** drag it back to the waiting list or press ✕. ✕ on the waiting list removes it.

Style LoRAs should affect the whole image, so put them in a normal LoRA node before this one.

### Trigger word and outfit buttons

Under every LoRA in use, the tag icon is for its **trigger words** and the shirt for its **outfits**.

- **In and out:** press the icon to add the words to the prompt, press again to take them out. Delete words you do not need this time in the prompt; the saved text does not change.
- **Edit:** double-click the text. Enter saves, Esc cancels.
- **Several outfits:** use ‹ ›. After the last one you can write a new one.
- **When you swap a LoRA:** only the words added with its buttons leave the prompt with it.

The first contents come from Forge's activation text (`name.json`) and the trigger words of LoRA Manager (or `name.civitai.info`). Your edits are saved in `ComfyUI/user/default/anima_triggers.json`. Nothing is written to the LoRA folders.

## Prompts from pictures

Drop a picture file on the node and it appears behind the boxes instead of opening its workflow. Use it to line up the places. It is only a reference: it is not used for the new picture and never saved. **Remove** goes back to the last picture made.

If the picture has prompts in it, `📋` appears next to `⛶`.

![Prompt window](images/en/ui_prompts.webp)

- **Common:** **Insert** replaces the common prompt.
- **Characters:** choose the tab that gets the prompt and LoRAs. The A of the picture can become your B.
- **Insert all:** common prompt, characters and places at once. The negative prompt stays as it is.

It reads pictures from ComfyUI and Forge/A1111, including the `<rgn>` blocks and masks of the Forge version.

## Face fix and inpaint

The FaceDetailer and Detailer of [Impact Pack](https://github.com/ltdrdata/ComfyUI-Impact-Pack) cut out a part of the picture and draw it again. **Anima Regional Detailer Link** applies the settings of the character in that part.

- **Inputs:** connect the same `positive` and `image` as for the detailer.
- **Outputs:** connect its `positive` and `detailer_hook` to the detailer, and the `MODEL` of **Anima Regional Attention** to the detailer's `model`. With the `MODEL` alone the places would be wrong.
- **`use_prompts`:** on for a face fix, off for an inpaint with a prompt of its own. Off applies only the LoRAs.

No face model is included. Load the one you like with [Impact Subpack](https://github.com/ltdrdata/ComfyUI-Impact-Subpack).

## Settings

| Setting | What it does | Default |
|---|---|---|
| `base` | How much of the common prompt reaches each place. Lower it if characters mix, raise it a little if the places do not fit together. | `0.15` |
| `feather` | How softly neighbouring places blend. Too much can mix neighbours. | `0.02` |
| `prepend` | Puts the common prompt in front of every character's prompt. Best left on. | on |

## Writing prompts

| Where | What to write |
|---|---|
| Common prompt | Shared actions, background, composition, and sentences that say who is where |
| Each character | Looks, LoRAs, clothes, expression, their own action |

- **Actions belong to the one who does them:** write brushing hair in the tab of the character who holds the brush, and describe the whole situation in the common prompt.
- **Avoid `solo`** in scenes with several characters. `1girl` is fine for describing each one.

## Examples

All were made in one pass, without style LoRAs or a hires step:

- Model: animayume v10
- Sampler: er_sde / Scheduler: beta
- Steps: 30 / CFG: 4
- `base` 0.15, `feather` 0.02 (defaults)

**Negative prompt**

```text
worst quality, low quality, bad anatomy, bad hands, extra fingers, blurry, watermark, text, nsfw, cleavage
```

`A:` and `B:` below are what is written in each tab, and `<lora:...>` stands for the LoRA used in that tab and its strength.

### 1. Two people

![Two people](images/basic.webp)

The simplest case, divided with **Split 2**. 832x1216, seed 2.

```text
Common: masterpiece, best quality, 2girls, side by side, standing, looking at viewer, smile, library, bookshelf, indoors, warm light, upper body, the girl with green hair stands on the left, the girl with blue hair stands on the right
A: 1girl, long green hair, single braid over shoulder, yellow eyes, round glasses, cream cardigan, white blouse, holding a book
B: 1girl, short blue hair, blue eyes, red baseball jacket, white t-shirt, headphones around neck, hand on own hip
```

### 2. Three people

![Three people](images/three.webp)

Divided with **Split 3**. The common prompt says who stands on the left, in the middle and on the right, in the order of the boxes. 1216x832, seed 3.

```text
Common: masterpiece, best quality, 3girls, standing side by side, looking at viewer, smile, seaside, blue sky, day, upper body, the blonde girl stands on the left, the black-haired girl stands in the middle, the red-haired girl stands on the right
A: 1girl, short blonde hair, blue eyes, white sailor hat, navy striped shirt, waving
B: 1girl, long straight black hair, purple eyes, lavender summer dress, straw hat, hands clasped
C: 1girl, red hair, high ponytail, green eyes, orange windbreaker, grin, arms crossed
```

### 3. Two character LoRAs

![Saber and Frieren](images/lora.webp)

One character LoRA each, from different series. Hair and clothes stay with their characters. 832x1216, seed 3.

```text
Common: masterpiece, best quality, 2girls, sitting side by side at a table, eating together, ramen restaurant, indoors, night, warm light, upper body, the blonde girl with a braided bun sits on the left, the girl with long white twintails sits on the right
A: <lora:Saber Anima:1> artoria pendragon (fate), saber (fate), 1girl, blonde hair, green eyes, ahoge, hair ribbon, blue ribbon, braided bun, sidelocks, white collared shirt, blue neck ribbon, holding chopsticks, happy
B: <lora:FrierenAnima:1> frieren, 1girl, elf, pointy ears, long white hair, twintails, green eyes, red drop earrings, white capelet, striped shirt, white skirt, black pantyhose, holding a cup, expressionless
```

### 4. Mask and character LoRAs

| Mask | Result |
|---|---|
| ![Mask](images/mask_painted.webp) | ![Brushing hair](images/mask.webp) |

The seated character is painted low, the one standing behind her high. Brushing is written only for B, and the common prompt says whose head is higher. 832x1216, seed 1.

```text
Common: masterpiece, best quality, 2girls, indoors, bedroom, morning, sunlight, cowboy shot, the white-haired elf girl sits in front on the left, the purple-haired girl stands behind her on the right and brushes her hair, the head of the purple-haired girl is higher
A: <lora:FrierenAnima:1> frieren, 1girl, elf, pointy ears, long white hair, green eyes, red drop earrings, white capelet, striped shirt, white skirt, black pantyhose, hair down, sitting, sleepy, closed mouth
B: <lora:Fern_anima_v1:1> fern, 1girl, long purple hair, blunt bangs, purple eyes, white dress, black robe, standing, holding hairbrush, brushing another's hair, looking down, gentle smile
```

## Good to know

- **Number of people:** 2 to 4 work well. With 6 the model often draws the wrong number.
- **Other regional nodes:** using them together with this one may not work.
- **Is it working?** While generating, the console shows a line starting with `[Anima Regional]` for every character.

## Uninstall

Delete the folder `ComfyUI/custom_nodes/comfyui-anima-regional-attention` and restart ComfyUI. If you used **Auto**, delete `ComfyUI/models/anima_regional` too.

## License

MIT. The models that **Auto** fetches keep their own licenses ([MODELS.md](MODELS.md)).
