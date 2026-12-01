# BOGUNON SIGNAGE

학교 전자게시판에 보건소식지와 공지 이미지를 송출하는 School Health Hub 프로그램입니다. 관리자 화면에서 장치를 연결하고 이미지를 배포할 수 있습니다. 제작 **쑤캥T**.

![SIGNAGE 초기 설정 화면](docs/images/initial-setup.png)

## 우리 학교에 설치하기

1. GitHub에 로그인하고 이 저장소의 [Use this template](https://github.com/school-health-hub/BOGUNON_SIGNAGE_TEMPLATE/generate)에서 본인 계정을 선택합니다. 복제본은 **Private**으로 만듭니다.
2. Windows PC에서는 [School Health Hub 설치 도우미 베타](https://github.com/school-health-hub/SCHOOL_HEALTH_HUB_INSTALLER/releases/tag/v1.0.0-beta.1)를 사용할 수 있습니다. ZIP을 풀고 `Start-Installer.cmd`를 실행합니다.
3. 새 Firebase 및 Vercel 환경을 사용해 [설치 안내](INSTALL.md)에 따라 배포합니다. 관리자 계정을 승인하고 [사용자 안내](USER_GUIDE.md)에 따라 장치 연결 및 첫 송출을 확인합니다.

설치에는 GitHub, Google, Vercel 계정이 필요합니다. 플레이어는 학교에서 사용할 브라우저와 장치에서 직접 확인하세요. 이 배포는 베타이며 설치 도우미를 통한 신규 학교 전체 설치는 **NOT VERIFIED**입니다.

Firebase Spark에는 사용량 한도가 있습니다. Vercel Hobby는 개인·비상업 이용 제한이 있으며 기관 사용과 조직 비공개 저장소 연결은 이용 조건을 확인해야 합니다. [Firestore 무료 한도](https://firebase.google.com/docs/firestore/quotas) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel 한도](https://vercel.com/docs/limits)

문제는 [문제 해결 안내](TROUBLESHOOTING.md)를 먼저 확인한 뒤 School Health Hub 소개 블로그에서 문의해 주세요. 로그나 캡처에 학교·학생 정보, 운영 주소, 키가 포함되지 않도록 합니다.
