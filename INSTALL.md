# 처음 설치하기

학교의 관리자 계정으로 진행하세요. 아래 예시의 프로젝트 이름과 URL은 모두 학교에서 만든 값으로 바꿉니다. 다른 학교 또는 기존 운영 시스템의 Firebase, 서비스 계정, Vercel 프로젝트를 재사용하지 마세요.

## 직접 하는 일과 자동으로 되는 일

| 담당자가 한 번 직접 하는 일 | 앱이나 연동이 처리하는 일 |
| --- | --- |
| 개인 비공개 저장소 복제, 학교 전용 Firebase 프로젝트와 웹 앱 생성 | Vercel 연결 후 기본 브랜치의 변경 자동 배포 |
| Google 로그인 활성화, Firestore 규칙 게시, 서버 자격 증명과 운영 도메인 등록 | 관리자 페이지에서 로그인 환경 확인 및 학교 정보 저장 |
| Firebase 콘솔에서 승인할 사람의 UID와 이메일 확인 | 장치 코드 발급, 첫 송출 확인, 마법사 완료 저장 |

GitHub 토큰이나 별도 배포 스크립트는 필요하지 않습니다. Vercel Deploy Button은 공개 Git 저장소에서 지원되므로, 이 비공개 템플릿은 GitHub에서 먼저 복제한 뒤 Vercel에서 가져옵니다. [Vercel Deploy Button](https://vercel.com/docs/deploy-button)

## 1. 저장소 복제

1. 템플릿의 GitHub 페이지에서 **Use this template → Create a new repository**를 선택합니다.
2. **Owner**에 개인 GitHub 계정을 선택하고, 저장소 이름을 입력한 뒤 **Private → Create repository**를 선택합니다.
3. 복제본 주소에 개인 계정 이름이 표시되고 저장소 이름 옆에 **Private** 표시가 있는지 확인합니다.
4. Vercel Hobby는 조직 소유의 비공개 저장소에 대한 Git 연결을 지원하지 않습니다. 개인 계정 비공개 복제본으로 자동 배포하며, 학교의 사용 목적과 관련 약관을 확인합니다. [Vercel Git 조건](https://vercel.com/docs/git#deploying-private-git-repositories)

## 2. 학교 전용 Firebase 만들기

1. [Firebase 콘솔](https://console.firebase.google.com/)에서 **프로젝트 만들기**를 선택합니다. Analytics는 선택 사항입니다. Spark 요금제를 유지합니다.
2. **프로젝트 개요 → 웹 앱 추가**에서 웹 앱을 만들고 SDK 설정의 Firebase 구성 객체를 복사합니다. `projectId`, `authDomain`, `apiKey`, `appId`가 포함된 JSON으로 사용합니다. `authDomain`은 프로젝트 ID에 `.firebaseapp.com`을 붙인 주소입니다.
3. **Authentication → 시작하기 → Sign-in method → Google**을 켜고 지원 이메일을 선택합니다.
4. **Firestore Database → 데이터베이스 만들기**에서 Standard와 프로덕션 모드를 선택합니다. **규칙** 탭에 복제본의 `firestore.rules` 전체를 붙여넣고 게시합니다. 브라우저에서 단일 승인 문서를 읽는 경우 외에는 기본 차단됩니다.

## 3. Firebase 서버 자격 증명 만들기

1. [Google Cloud 서비스 계정](https://console.cloud.google.com/iam-admin/serviceaccounts) 화면 상단에서 이 학교의 Firebase 프로젝트를 선택합니다. **서비스 계정 만들기**로 이 앱 전용 계정을 만듭니다.
2. 역할은 **Cloud Datastore User** (`roles/datastore.user`)와 **Firebase Authentication Viewer** (`roles/firebaseauth.viewer`)를 부여합니다. 서비스 계정의 **키 → 키 추가 → 새 키 만들기 → JSON**에서 키를 만듭니다.
3. 키 파일은 다음 단계의 Vercel Production 환경변수에 직접 입력합니다. 학교 조직에서 키 발급을 제한하는 경우 학교 IT 담당자에게 승인된 서비스 인증 방식이 있는지 문의하세요. 조직 보안 정책을 낮추지 마세요.

## 4. Vercel에 연결

1. [Vercel 새 프로젝트](https://vercel.com/new)에서 1단계의 개인 비공개 저장소를 **Import**합니다. Node.js 24를 선택합니다.
2. **Environment Variables**의 Production에 아래 세 항목을 등록합니다. `FIREBASE_SERVICE_ACCOUNT_JSON`과 `CRON_SECRET`은 보호된 값으로 입력합니다.

   | 이름 | 값 |
   | --- | --- |
   | `FIREBASE_WEB_CONFIG` | 2단계에서 복사한 웹 앱 구성 JSON |
   | `FIREBASE_SERVICE_ACCOUNT_JSON` | 3단계에서 만든 서버 자격 증명 JSON 전체 |
   | `CRON_SECRET` | 비밀번호 생성기로 만든 32자 이상의 무작위 문자열 |

3. Firebase 콘솔이 제공하는 `const firebaseConfig = { … }` 코드에서 필요한 네 값을 옮깁니다. Vercel에는 속성 이름과 값을 모두 큰따옴표로 감싼 JSON만 입력하세요. 다음은 형식 예시입니다.

   ```json
   {"projectId":"your-school-project","authDomain":"your-school-project.firebaseapp.com","apiKey":"복사한 값","appId":"복사한 값"}
   ```

4. 최초 배포 전에는 **Deploy**를 선택합니다. 이미 배포했다면 **Deployments → 최신 Production 배포 → ⋯ → Redeploy**로 Production 환경변수를 반영합니다. **Ready**는 빌드 완료 상태입니다. 배포 주소의 `/api/config`에서 학교 Firebase 프로젝트 ID가 표시되는지 확인하세요. `503`이면 Production 환경변수와 재배포 여부를 확인합니다.
5. Firebase **Authentication → Settings → Authorized domains → Add domain**에 Production 호스트 이름만 추가합니다. 주소 앞의 `https://`와 경로는 빼고 입력합니다.
6. 이제 운영 주소에 `/admin`, `/player`, `/q`를 붙여 접속합니다. 이후 기본 브랜치 변경은 Vercel Git 연동이 자동 배포합니다.

## 5. 최초 관리자 승인과 첫 송출

1. `/admin`에서 승인할 학교 Google 계정으로 로그인합니다. 처음에는 승인 전이므로 관리 화면 접근이 제한됩니다.
2. Firebase **Authentication → Users**에서 방금 로그인한 이메일을 확인하고 해당 사용자 **UID**를 복사합니다.
3. **Firestore → 데이터 → 컬렉션 시작**에서 컬렉션 ID `admins`, 문서 ID에 UID를 입력합니다. `active`는 **boolean** `true`, `verifiedEmail`은 **string**으로 로그인 이메일을 그대로 입력합니다. 먼저 접속한 사람에게 자동으로 관리자 권한이 부여되지 않습니다.
4. 관리자 페이지의 **다시 시도**를 눌러 승인 상태를 갱신합니다. 설치 마법사에서 학교 이름과 선택 사항인 로고를 입력하고 **다음**을 누릅니다. 예를 들어 학교 이름은 `푸른초등학교`, 게시판 이름은 `현관 전자게시판`, 기본 방향은 **세로**를 선택합니다. **저장하고 계속**을 누릅니다.
5. 사이니지의 `/player`에 표시된 코드를 **장치 관리**에 입력해 연결합니다. 첫 보건소식지 이미지와 장치를 선택하고 **송출**을 누릅니다.
6. 플레이어에 첫 이미지가 나타나면 필요 시 **첫 송출 상태 확인**을 누릅니다. **STEP 7 / 7 → 설정 완료 및 대시보드 이동**으로 마칩니다. 이후 접속할 때 대시보드가 바로 표시됩니다. [사용자 안내](USER_GUIDE.md)

아래는 합성 계정을 사용해 Cloud Chromium에서 실행한 실제 설치 화면입니다.

![설치 마법사 STEP 3 화면](docs/images/initial-setup.png)

## 무료 범위

Firebase Spark와 Vercel Hobby는 각 서비스의 무료 할당량과 이용 조건이 적용됩니다. Hobby 사용 목적은 약관을 확인하세요. 무료 한도를 넘으면 송출이나 빌드가 제한될 수 있습니다. Firebase Storage, 유료 Cron, 별도 GitHub 배포 토큰을 사용하지 않습니다. GitHub Actions를 사용한다면 저장소의 무료 잔여량과 유료 초과 차단을 확인하세요. [Firebase 요금제](https://firebase.google.com/pricing) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel 약관](https://vercel.com/legal/terms)
