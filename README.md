# Anima Regional Attention (ComfyUI)

[English](README.md)

**Anima Regional Attention**은 ComfyUI에서 Anima 모델을 사용할 때, 하나의 이미지 안에 여러 캐릭터를 보다 정교하게 배치하고 표현할 수 있도록 도와주는 커스텀 노드입니다. Forge Neo용 [anima-regional-attention](https://github.com/drawaing/anima-regional-attention)의 ComfyUI 버전입니다.

일반적인 프롬프트만으로도 여러 캐릭터를 함께 생성할 수 있지만, 캐릭터마다 서로 다른 LoRA를 적용하거나 각자의 외형과 동작을 명확하게 구분해야 하는 경우에는 한계가 있습니다. 이 노드는 이미지의 특정 영역에 개별 프롬프트와 LoRA를 적용하는 방식으로 이러한 문제를 보완합니다.

주요 기능은 다음과 같습니다.

- **캐릭터별 탭:** A, B 탭마다 프롬프트와 LoRA를 따로 적습니다. `<rgn>` 같은 태그를 외울 필요가 없습니다.
- **영역별 LoRA 적용:** 캐릭터마다 서로 다른 LoRA를 적용해 외형이나 의상이 서로 섞이는 현상을 줄일 수 있습니다.
- **박스와 마스크로 영역 지정:** 노드 안에서 박스를 끌어서 배치하거나, 직접 색을 칠해 영역을 지정합니다.
- **자동 박스와 자동 마스크:** 그림에서 사람을 찾아 박스나 마스크를 만들어 줍니다.
- **자연스러운 캐릭터 상호작용:** 캐릭터를 따로 생성하지 않고 한 번에 함께 생성하므로 서로 닿는 장면도 표현할 수 있습니다.
- **LoRA 대기열:** LoRA를 여러 개 준비해 두고, 끌어다 놓아 캐릭터에 바로 바꿔 끼울 수 있습니다.
- **트리거와 옷 버튼:** LoRA의 트리거 단어와 옷 설명을 버튼으로 프롬프트에 넣고 뺍니다.
- **그림에서 프롬프트 가져오기:** ComfyUI나 Forge로 만든 그림을 끌어다 놓으면 공통, 캐릭터별 프롬프트를 나눠서 보고 골라 넣을 수 있습니다.

![세이버 × 프리렌](images/lora.webp)

## 이런 경우에 사용하면 좋습니다

Anima는 프롬프트만으로도 간단한 2인 구도를 비교적 자연스럽게 생성할 수 있습니다. 따라서 모든 다인 구도에 이 노드가 필요한 것은 아닙니다. 대표적인 사용 사례는 다음과 같습니다.

- **서로 다른 캐릭터 LoRA를 사용하는 경우:** LoRA는 기본적으로 이미지 전체에 영향을 주기 때문에, 두 개 이상을 함께 사용하면 외형이나 의상이 섞일 수 있습니다.
- **캐릭터별 동작을 구분해야 하는 경우:** 한 캐릭터가 다른 캐릭터의 머리를 빗겨 주는 장면처럼, 누가 어떤 동작을 하는지 명확하게 지정할 수 있습니다.
- **복잡한 구도를 구현해야 하는 경우:** 앞뒤로 겹친 자세나 키 차이처럼 좌우 분할만으로 표현하기 어려운 구도에 활용할 수 있습니다.

## 설치

`ComfyUI/custom_nodes` 폴더에서 아래 명령을 실행한 다음 ComfyUI를 재시작합니다.

```text
git clone https://github.com/drawaing/comfyui-anima-regional-attention
```

**자동** 버튼에는 파이썬 패키지 `ultralytics`가 필요합니다. ComfyUI Manager로 설치하면 함께 설치됩니다. 직접 설치할 때는 ComfyUI가 사용하는 파이썬으로 `pip install ultralytics`를 실행하세요. 없어도 나머지 기능은 모두 사용할 수 있습니다.

노드는 **Anima Regional** 메뉴에 있습니다. ComfyUI 언어가 한국어면 한국어로, 그 밖에는 영어로 표시됩니다.

이 노드는 **Anima 모델을 대상으로 제작**되었으며, SDXL 등 다른 모델에서는 사용할 수 없습니다.

[LoRA Manager](https://github.com/willmiao/ComfyUI-Lora-Manager)를 함께 설치하면 LoRA를 썸네일로 보면서 고를 수 있습니다. 없어도 이름을 직접 적어 사용할 수 있습니다.

## 노드 종류

노드 추가 메뉴의 **Anima Regional**에 5개가 있습니다. 여러 명을 그리는 데 꼭 필요한 것은 **Anima 지역 어텐션** 하나이고, 나머지는 예제 워크플로우에 이미 연결되어 있습니다.

### Anima 지역 어텐션

<img src="images/ko/node_regional.webp" width="340" alt="Anima 지역 어텐션">

캐릭터마다 프롬프트, LoRA, 자리를 따로 정하는 중심 노드입니다.

- **위쪽:** 박스나 마스크로 캐릭터의 자리를 정합니다.
- **A, B 탭:** 캐릭터를 골라 프롬프트를 적습니다.
- **아래쪽:** 그 캐릭터에 적용할 LoRA를 고릅니다.
- **연결:** 모델과 KSampler 사이. 자세한 연결은 [기본 사용법](#기본-사용법)에 있습니다.

### Anima 지역 보정 연결

<img src="images/ko/node_detailer.webp" width="373" alt="Anima 지역 보정 연결">

얼굴 보정과 인페인트에도 그 자리 캐릭터의 프롬프트와 LoRA를 적용합니다. 얼굴을 다시 그릴 때 다른 캐릭터와 섞이지 않게 해 줍니다.

- **`use_prompts`:** 끄면 LoRA만 적용합니다.
- **연결:** Impact Pack의 FaceDetailer나 Detailer 앞. 자세한 연결은 [얼굴 보정과 인페인트](#얼굴-보정과-인페인트)에 있습니다.

### 포지와 같은 노이즈 (er_sde)

<img src="images/ko/node_noise.webp" width="373" alt="포지와 같은 노이즈 (er_sde)">

Forge와 같은 노이즈를 사용합니다. 시드와 설정이 같으면 Forge와 거의 같은 그림이 나옵니다. er_sde 샘플러에만 적용되며, 없어도 됩니다.

- **연결:** 모델과 **Anima 지역 어텐션** 사이

### hires 크기로 키우기

<img src="images/ko/node_hires.webp" width="373" alt="hires 크기로 키우기">

업스케일 모델로 그림을 키우고, 크기를 Forge의 Hires. fix처럼 64의 배수로 맞춥니다.

- **`scale`:** 몇 배로 키울지 정합니다. 기본값은 1.5배입니다.
- **연결:** VAE 디코드와 Hires용 VAE 인코드 사이

### Anima 버튼

<img src="images/ko/node_buttons.webp" width="373" alt="Anima 버튼">

예제 워크플로우에서 Hires와 얼굴 보정을 실행하는 버튼입니다. 각 버튼의 설명은 [예제 워크플로우](#예제-워크플로우)에 있습니다.

- **연결:** 하지 않습니다. 예제 워크플로우의 노드를 찾아서 실행하므로, 다른 워크플로우에 넣으면 동작하지 않습니다.

## 예제 워크플로우

그림 뽑기, Hires, 얼굴 보정, 인페인트가 모두 연결된 워크플로우가 들어 있습니다. ComfyUI에서 **템플릿**을 열고 왼쪽 목록 맨 아래의 **확장 기능 → comfyui-anima-regional-attention**에서 고릅니다.

![예제 워크플로우](images/ko/workflow.webp)

| 필요한 확장 | 용도 |
|---|---|
| [LoRA Manager](https://github.com/willmiao/ComfyUI-Lora-Manager) | 화풍 LoRA |
| [Impact Pack](https://github.com/ltdrdata/ComfyUI-Impact-Pack) | 얼굴 보정과 인페인트 |
| [Impact Subpack](https://github.com/ltdrdata/ComfyUI-Impact-Subpack) | 얼굴 찾기. 얼굴 보정을 켤 때만 필요합니다. |

처음에는 모델, 텍스트 인코더, VAE, 업스케일러를 가지고 있는 파일로 고릅니다. 그다음에는 버튼으로 이어서 작업합니다.

| 버튼 | 하는 일 |
|---|---|
| **✨ 마지막 그림 hires** | 마지막 그림을 그때의 시드와 프롬프트 그대로 1.5배 키웁니다. |
| **얼굴 보정** | Hires 뒤에 얼굴을 한 번 더 그립니다. 처음에는 꺼져 있습니다. 켜기 전에 얼굴 찾는 모델을 고르세요. |
| **매번 hires까지** | 실행할 때마다 Hires까지 이어서 합니다. |
| **🖌️ 이 그림 인페인트하기** | Hires 결과를 인페인트로 넘깁니다. **🖌️ 마지막 그림 가져오기**는 마지막 결과를 가져옵니다. |
| **▶ 칠한 곳 다시 그리기** | 마스크 편집기에서 칠한 곳만 다시 그립니다. 인페인트 프롬프트를 비워 두면 공통과 그 자리 캐릭터의 프롬프트를 사용합니다. |
| **📋 프롬프트 가져오기** | 공통과 칠한 자리의 캐릭터 프롬프트를 인페인트 칸에 적어 줍니다. 바꿀 곳만 고치면 됩니다. |
| **🖌️ 다시 인페인트하기** | 인페인트한 그림을 다시 인페인트로 넘겨 다른 곳을 이어서 고칩니다. |
| **✨ 이 그림 hires** | 인페인트한 그림을 키웁니다. |

흐리게 보이는 노드는 꺼져 있는 것이며, 버튼을 누르면 필요한 부분만 실행됩니다. Subpack이 없으면 얼굴을 찾는 노드가 빨갛게 표시되지만, 얼굴 보정을 켜지 않으면 나머지는 그대로 사용할 수 있습니다.

## 기본 사용법

### 1. 노드 연결

**Anima 지역 어텐션** 노드를 모델과 KSampler 사이에 넣습니다.

![연결 예시](images/ko/ui_connect.webp)

| 연결 | 내용 |
|---|---|
| `model` | 모델. 화풍 LoRA를 쓴다면 그 다음에 연결합니다. |
| `clip` | 텍스트 인코더 |
| `positive` | KSampler에 연결한 것과 같은 긍정 프롬프트 |
| `mask_image` | 선택 사항. 다른 프로그램에서 색칠한 마스크 그림 |
| 출력 `MODEL` | KSampler의 `model`에 연결합니다. |

긍정과 부정 프롬프트는 원래대로 KSampler에도 연결합니다. Hires용 KSampler가 따로 있다면 같은 `MODEL`을 연결하면 됩니다.

### 2. 프롬프트 작성

- **공통 프롬프트:** `positive`에 연결한 프롬프트 노드에 화풍, 인원수, 구도, 배경, 함께 수행하는 동작을 적습니다.
- **캐릭터 프롬프트:** 노드에서 **A**, **B** 탭을 눌러 각 캐릭터의 외형, 의상, 표정, 동작을 적습니다.

탭은 편집할 캐릭터를 고르는 것이며, 생성할 때는 **켜짐** 상태인 모든 탭이 함께 적용됩니다. **+ 캐릭터**로 최대 6명까지 추가할 수 있습니다.

프롬프트 칸이 좁으면 아래쪽 막대를 끌어서 늘립니다. 더블클릭하면 원래 크기로 돌아갑니다. **접기**를 누르면 LoRA 목록이 숨고 그 자리를 프롬프트 칸이 사용합니다.

## 박스로 영역 지정하기

**켜져 있는 쪽(박스 또는 마스크)의 위치로 생성**합니다. 바꿔도 다른 쪽에서 만든 내용은 지워지지 않습니다.

| | 박스 | 마스크 |
|---|---|---|
| **모양** | 캐릭터마다 네모 하나 | 자유롭게 |
| **겹친 곳** | 앞에 있는 박스가 차지 | 칠한 색이 차지 |
| **맞는 구도** | 나란히 서기처럼 간단한 구도 | 포옹이나 업기처럼 닿거나 겹치는 자세 |

![박스](images/ko/ui_box.webp)

*3명을 눌러 똑같이 나눈 모습*

- **자동:** 뒤에 깔린 그림에서 사람을 찾아 박스를 놓습니다. [자동 박스와 자동 마스크](#자동-박스와-자동-마스크)를 참고하세요.
- **2명, 3명:** 박스를 똑같이 나눕니다. 남는 캐릭터는 내용을 둔 채 꺼집니다.
- **↔ 가로 / ↕ 세로:** 좌우로 놓인 박스를 위아래로, 또는 그 반대로 바꿉니다.
- **이동과 크기 조절:** 박스를 끌어서 옮기고, 가장자리를 끌어서 크기를 바꿉니다. 빈 곳을 끌면 열린 탭의 박스를 새로 그립니다.
- **겹칠 때:** 겹친 곳은 앞에 있는 박스가 차지합니다. **맨 앞으로**로 순서를 바꿉니다.
- **삭제:** 박스나 탭을 고르고 Delete 키를 누릅니다.
- **되돌리기:** Ctrl+Z로 되돌립니다.

## 마스크로 영역 지정하기

두 사람의 몸이 얽힌 구도는 네모로 나누기 어렵습니다. 이때는 **마스크**를 눌러 열린 탭의 색으로 직접 칠합니다. `⛶`를 누르면 화면 가득 커져서 칠하기 편합니다.

![마스크](images/ko/ui_mask.webp)

*크게 보기에서 칠한 모습*

| 색 | 빨강 | 파랑 | 초록 | 노랑 | 하늘색 | 보라색 |
|---|---|---|---|---|---|---|
| **캐릭터** | A | B | C | D | E | F |

- **자동:** 뒤에 깔린 그림에서 사람을 찾아 칠해 줍니다.
- **지우개:** **지우개**를 켜거나, Shift 키를 누른 채로 또는 오른쪽 버튼으로 칠하면 지워집니다.
- **붓 크기:** 그림 위에서 휠을 굴리거나 막대로 조절합니다.
- **박스대로 칠하기:** 지금 박스를 그대로 칠해 줍니다. 여기서 시작해 다듬으면 편합니다.
- **다른 그림 사용:** 위 색으로 칠한 그림을 `mask_image`에 연결해도 됩니다. 이때는 노드에서 칠한 것 대신 그 그림을 사용합니다.

### 마스크 작성 시 참고 사항

- **얼굴과 신체 영역:** 얼굴, 머리카락, 몸통은 경계에 걸리지 않도록 여유 있게 칠하는 것이 좋습니다.
- **상호작용 영역:** 손이 닿는 부분이나 두 캐릭터 사이는 비워 두면 자연스럽게 이어질 여지가 생깁니다. 비운 곳에는 공통 프롬프트만 적용됩니다.
- **구도와 마스크의 일치:** 공통 프롬프트에도 누가 어디에 있는지, 누구 머리가 더 높은지 적어 주세요. 마스크와 문장이 어긋나면 캐릭터가 뒤바뀌기 쉽습니다.

## 자동 박스와 자동 마스크

박스나 마스크에서 **자동**을 누르면 뒤에 깔린 그림에서 사람을 찾아 자리를 만듭니다. 마음에 드는 구도의 그림이 있을 때 같은 자리로 다시 뽑기 좋습니다.

![자동 박스와 자동 마스크](images/auto.webp)

*왼쪽은 자동 박스, 오른쪽은 자동 마스크의 결과*

1. 그림을 한 장 뽑거나, 가지고 있는 그림을 노드에 끌어다 놓습니다.
2. **박스** 또는 **마스크**를 누르고 **자동**을 누릅니다.
3. 어긋난 곳은 끌거나 칠해서 다듬습니다. 마음에 들지 않으면 Ctrl+Z로 되돌립니다.

- **순서:** 왼쪽에 있는 사람부터 A, B, C가 됩니다. 최대 6명까지 찾습니다.
- **캐릭터 내용:** 프롬프트와 LoRA는 그대로입니다. 사람이 더 많으면 빈 탭이 생기고, 적으면 남는 탭은 내용을 둔 채 꺼집니다.
- **무엇을 고를까:** 나란히 선 구도는 박스, 포옹이나 업기처럼 얽힌 구도는 마스크가 맞습니다. 마스크는 얽힌 팔다리를 대강 나누므로 필요하면 다듬으세요.
- **걸리는 시간:** RTX 3060에서 박스는 약 0.5초, 마스크는 약 1.5초입니다. 처음 한 번은 몇 초 더 걸립니다. 그림을 뽑는 중에도 누를 수 있습니다.
- **인식 모델:** 처음 누를 때 저절로 받아 `ComfyUI/models/anima_regional`에 저장합니다. 박스만 쓰면 96MB, 마스크까지 쓰면 모두 174MB입니다. 출처와 라이선스는 [MODELS.md](MODELS.md)에 있습니다.

## LoRA 사용하기

![LoRA와 대기열](images/ko/ui_lora.webp)

*A에는 세이버를 적용하고, 페른은 대기열에 둔 모습*

**+ 로라**를 누르면 LoRA Manager의 선택 창이 열리고, 고른 LoRA는 **대기열**에 들어갑니다. LoRA Manager에서 이 노드로 보낸 것도 대기열로 갑니다. **대기열에 있는 LoRA는 그림에 적용되지 않습니다.**

- **교체:** 대기열에서 탭이나 박스로 끌어다 놓으면 그 캐릭터의 LoRA와 바뀌고, 있던 LoRA는 대기열로 내려갑니다.
- **하나만 교체:** 적용된 LoRA 위에 놓으면 그것만 바뀝니다.
- **추가:** 끌 때 목록 위에 나타나는 **여기에 놓아 로라 추가**에 놓으면 교체하지 않고 더합니다.
- **내리기:** 대기열로 끌어내리거나 ✕를 누릅니다. 대기열에서 ✕를 누르면 목록에서 빠집니다.

화풍 LoRA는 이미지 전체에 적용되어야 하므로, 이 노드가 아니라 앞쪽의 일반 LoRA 노드에 넣습니다.

### 트리거와 옷 버튼

적용된 LoRA 밑의 이름표 아이콘은 **트리거**, 옷 아이콘은 **옷**입니다.

- **넣고 빼기:** 아이콘을 누르면 프롬프트 뒤에 추가되고, 다시 누르면 빠집니다. 이번 그림에 필요 없는 단어는 프롬프트에서 지우면 됩니다. 저장된 글은 바뀌지 않습니다.
- **고치기:** 글을 더블클릭해 고칩니다. Enter로 저장하고 Esc로 취소합니다.
- **옷 여러 벌:** ‹ ›로 넘깁니다. 마지막에서 한 번 더 넘기면 새 옷을 적을 수 있습니다.
- **LoRA를 바꿀 때:** 버튼으로 넣은 단어만 프롬프트에서 함께 빠집니다.

처음 내용은 Forge의 활성화 텍스트(`이름.json`)와 LoRA Manager의 트리거 단어(없으면 `이름.civitai.info`)에서 가져옵니다. 고친 내용은 `ComfyUI/user/default/anima_triggers.json`에 저장하며, LoRA 폴더에는 아무 파일도 만들지 않습니다.

## 그림에서 프롬프트 가져오기

그림 파일을 노드에 끌어다 놓으면 워크플로우가 열리는 대신 박스 뒤에 깔립니다. 그림을 보면서 위치를 맞출 때 사용합니다. 참고용이므로 생성에 쓰이지 않고 저장되지도 않습니다. **그림 빼기**를 누르면 마지막에 만든 그림으로 돌아갑니다.

그 그림에 프롬프트가 들어 있으면 `⛶` 옆에 `📋`가 나타납니다.

![프롬프트 창](images/ko/ui_prompts.webp)

- **공통:** **넣기**를 누르면 공통 프롬프트가 바뀝니다.
- **캐릭터:** 넣을 탭을 고르면 그 탭에 프롬프트와 LoRA가 들어갑니다. A에 있던 캐릭터를 B에 넣을 수도 있습니다.
- **모두 넣기:** 공통과 캐릭터, 위치까지 한 번에 넣습니다. 네거티브는 바꾸지 않습니다.

ComfyUI 그림과 Forge/A1111 그림을 읽으며, Forge 버전의 `<rgn>` 블록과 마스크도 가져옵니다.

## 얼굴 보정과 인페인트

[Impact Pack](https://github.com/ltdrdata/ComfyUI-Impact-Pack)의 FaceDetailer나 Detailer는 그림 일부를 잘라서 다시 그립니다. **Anima 지역 보정 연결** 노드를 쓰면 자른 자리에 있는 캐릭터의 설정이 적용됩니다.

- **입력:** `positive`와 `image`에 Detailer에 넣는 것과 같은 것을 연결합니다.
- **출력:** 나온 `positive`와 `detailer_hook`을 Detailer에 연결하고, Detailer의 `model`에는 **Anima 지역 어텐션**의 `MODEL`을 연결합니다. 이 노드 없이 `MODEL`만 연결하면 자리가 맞지 않습니다.
- **`use_prompts`:** 얼굴 보정은 켜고, 프롬프트를 따로 적는 인페인트는 끕니다. 끄면 LoRA만 적용됩니다.

얼굴을 찾는 모델은 들어 있지 않습니다. [Impact Subpack](https://github.com/ltdrdata/ComfyUI-Impact-Subpack)으로 원하는 모델을 불러와 사용하세요.

## 설정

| 설정 | 설명 | 기본값 |
|---|---|---|
| `base` | 각 영역에 공통 프롬프트가 얼마나 반영될지 정합니다. 특징이 섞이면 낮추고, 영역 사이가 부자연스러우면 조금씩 높입니다. | `0.15` |
| `feather` | 영역이 만나는 경계를 얼마나 부드럽게 연결할지 정합니다. 지나치게 높이면 옆 캐릭터와 섞일 수 있습니다. | `0.02` |
| `prepend` | 공통 프롬프트를 각 캐릭터 프롬프트 앞에 붙입니다. 특별한 이유가 없다면 켜 두는 것이 좋습니다. | 켜짐 |

## 프롬프트 작성 요령

| 프롬프트 위치 | 작성할 내용 |
|---|---|
| 공통 프롬프트 | 함께 수행하는 동작, 배경, 전체 구도, 누가 어디에 있는지 설명하는 문장 |
| 각 캐릭터 | 외형, LoRA, 의상, 표정, 개별적으로 수행하는 동작 |

- **동작은 하는 사람에게:** 머리를 빗겨 주는 동작은 빗겨 주는 캐릭터의 탭에 적습니다. 공통에는 전체 상황을 문장으로 적습니다.
- **`solo` 태그 사용 주의:** 여러 캐릭터가 나오는 장면에서는 사용하지 않는 것이 좋습니다. `1girl`은 각 캐릭터를 설명하는 용도로 사용할 수 있습니다.

## 생성 예제

화풍 LoRA와 Hires 없이 한 번에 생성한 결과입니다. 생성 환경은 다음과 같습니다.

- 모델: animayume v10
- 샘플러: er_sde / 스케줄러: beta
- Steps: 30 / CFG: 4
- `base` 0.15, `feather` 0.02 (기본값)

**네거티브 프롬프트**

```text
worst quality, low quality, bad anatomy, bad hands, extra fingers, blurry, watermark, text, nsfw, cleavage
```

아래에서 `A:`, `B:`는 각 탭에 적은 내용입니다. `<lora:...>`는 그 탭에 적용한 LoRA와 강도를 뜻합니다.

### 1. 기본 2인 구도

![기본 2인](images/basic.webp)

**2명**을 눌러 좌우로 나눈 가장 기본적인 예제입니다. 크기는 832x1216, 시드는 2입니다.

```text
공통: masterpiece, best quality, 2girls, side by side, standing, looking at viewer, smile, library, bookshelf, indoors, warm light, upper body, the girl with green hair stands on the left, the girl with blue hair stands on the right
A: 1girl, long green hair, single braid over shoulder, yellow eyes, round glasses, cream cardigan, white blouse, holding a book
B: 1girl, short blue hair, blue eyes, red baseball jacket, white t-shirt, headphones around neck, hand on own hip
```

### 2. 3인 구도

![3인](images/three.webp)

**3명**을 눌러 나눴습니다. 공통 프롬프트에 누가 왼쪽, 가운데, 오른쪽에 서는지 적어 박스 순서와 맞췄습니다. 크기는 1216x832, 시드는 3입니다.

```text
공통: masterpiece, best quality, 3girls, standing side by side, looking at viewer, smile, seaside, blue sky, day, upper body, the blonde girl stands on the left, the black-haired girl stands in the middle, the red-haired girl stands on the right
A: 1girl, short blonde hair, blue eyes, white sailor hat, navy striped shirt, waving
B: 1girl, long straight black hair, purple eyes, lavender summer dress, straw hat, hands clasped
C: 1girl, red hair, high ponytail, green eyes, orange windbreaker, grin, arms crossed
```

### 3. 캐릭터 LoRA 2개 적용

![세이버 × 프리렌](images/lora.webp)

서로 다른 작품의 캐릭터 LoRA를 하나씩 적용했습니다. 머리 모양과 의상이 섞이지 않고 각 캐릭터에 맞게 유지됩니다. 크기는 832x1216, 시드는 3입니다.

```text
공통: masterpiece, best quality, 2girls, sitting side by side at a table, eating together, ramen restaurant, indoors, night, warm light, upper body, the blonde girl with a braided bun sits on the left, the girl with long white twintails sits on the right
A: <lora:Saber Anima:1> artoria pendragon (fate), saber (fate), 1girl, blonde hair, green eyes, ahoge, hair ribbon, blue ribbon, braided bun, sidelocks, white collared shirt, blue neck ribbon, holding chopsticks, happy
B: <lora:FrierenAnima:1> frieren, 1girl, elf, pointy ears, long white hair, twintails, green eyes, red drop earrings, white capelet, striped shirt, white skirt, black pantyhose, holding a cup, expressionless
```

### 4. 마스크와 캐릭터 LoRA 조합

| 마스크 | 생성 결과 |
|---|---|
| ![마스크](images/mask_painted.webp) | ![머리 빗겨 주기](images/mask.webp) |

앉아 있는 캐릭터는 낮게, 뒤에 선 캐릭터는 높게 칠했습니다. 빗겨 주는 동작은 B에만 적고, 누구 머리가 더 높은지는 공통 프롬프트에 적었습니다. 크기는 832x1216, 시드는 1입니다.

```text
공통: masterpiece, best quality, 2girls, indoors, bedroom, morning, sunlight, cowboy shot, the white-haired elf girl sits in front on the left, the purple-haired girl stands behind her on the right and brushes her hair, the head of the purple-haired girl is higher
A: <lora:FrierenAnima:1> frieren, 1girl, elf, pointy ears, long white hair, green eyes, red drop earrings, white capelet, striped shirt, white skirt, black pantyhose, hair down, sitting, sleepy, closed mouth
B: <lora:Fern_anima_v1:1> fern, 1girl, long purple hair, blunt bangs, purple eyes, white dress, black robe, standing, holding hairbrush, brushing another's hair, looking down, gentle smile
```

## 알아 둘 점

- **인원수:** 2~4명일 때 안정적입니다. 6명은 모델이 사람 수를 틀리는 경우가 많습니다.
- **다른 영역 분할 노드와의 충돌:** 다른 영역 분할 노드와 함께 사용하면 정상적으로 동작하지 않을 수 있습니다.
- **정상 작동 여부 확인:** 생성할 때 콘솔에 `[Anima Regional]`로 시작하는 줄이 캐릭터마다 출력됩니다.

## 삭제

`ComfyUI/custom_nodes/comfyui-anima-regional-attention` 폴더를 삭제하고 ComfyUI를 재시작하면 됩니다. **자동** 버튼을 썼다면 `ComfyUI/models/anima_regional` 폴더도 삭제합니다.

## 라이선스

MIT. **자동** 버튼이 받는 모델은 각자의 라이선스를 따릅니다([MODELS.md](MODELS.md)).
