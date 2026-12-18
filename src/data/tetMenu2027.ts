import type { TetDeliveryDateOption, TetMenuItem, TetStoreConfig } from '../types/tet.ts';

export const TET_CATEGORIES = [
  'MÓN CỔ TRUYỀN – BÀY CỖ, THẮP HƯƠNG',
  'MÓN LAI RAI TỤ TẬP',
  'MÓN ÂU – Á',
  'MÓN NƯỚNG – LẨU',
  'ĐỒ KHÔ',
  'BÁNH KẸO – OMAI',
] as const;

/**
 * Verified 2027 Lunar -> Solar delivery schedule (15 âm to 27 âm).
 * Tet Dinh Mui Mung 1 = 06/02/2027; 29 am (Giao thua) = 05/02/2027 (no 30 am).
 */
export const DEFAULT_TET_DELIVERY_DATES: TetDeliveryDateOption[] = [
  { lunar: '15 âm', solar: '22/01/2027', weekday: 'Thứ 6', note: 'Mở trả hàng', enabled: true },
  { lunar: '16 âm', solar: '23/01/2027', weekday: 'Thứ 7', enabled: true },
  { lunar: '17 âm', solar: '24/01/2027', weekday: 'CN', enabled: true },
  { lunar: '18 âm', solar: '25/01/2027', weekday: 'Thứ 2', enabled: true },
  { lunar: '19 âm', solar: '26/01/2027', weekday: 'Thứ 3', enabled: true },
  { lunar: '20 âm', solar: '27/01/2027', weekday: 'Thứ 4', enabled: true },
  { lunar: '21 âm', solar: '28/01/2027', weekday: 'Thứ 5', enabled: true },
  { lunar: '22 âm', solar: '29/01/2027', weekday: 'Thứ 6', enabled: true },
  { lunar: '23 âm', solar: '30/01/2027', weekday: 'Thứ 7', note: 'Ông Công Ông Táo', enabled: true },
  { lunar: '24 âm', solar: '31/01/2027', weekday: 'CN', enabled: true },
  { lunar: '25 âm', solar: '01/02/2027', weekday: 'Thứ 2', enabled: true },
  { lunar: '26 âm', solar: '02/02/2027', weekday: 'Thứ 3', enabled: true },
  { lunar: '27 âm', solar: '03/02/2027', weekday: 'Thứ 4', note: 'Ngày trả cuối', enabled: true },
];

export const DEFAULT_TET_CONFIG: TetStoreConfig = {
  campaignTitle: 'MENU TẾT MEXUCXICH CUISINE 2027',
  subtitle: 'Trả hàng từ 15 âm đến hết 27 âm (năm nay không có 30 âm)',
  hotline: '0904047976',
  facebookUrl: 'https://www.facebook.com/hoangminhhang',
  logoUrl: '',
  activePriceTier: 'preorder',
  preorderNote: 'Đặt trước giữ giá ưu đãi và giữ lịch giao đẹp',
  isOpen: true,
  depositPercent: 0,
  bankCode: 'TCB',
  bankAccount: '10520110621010',
  bankAccountName: 'BÙI THỊ TUYẾT MAI',
  bankNote: 'Nội dung: Mã đơn + Tên/SĐT và gửi bill cho shop ạ',
  categories: [...TET_CATEGORIES],
  freeShipThreshold: 2000000,
  shipPolicyNote:
    'Chưa gồm phí ship (30k 5 quận nội thành cũ & Long Biên; 40k các quận còn lại — Shop chốt riêng sau).',
  deliveryDates: DEFAULT_TET_DELIVERY_DATES,
  timeSlots: [
    'Sáng (8h - 11h30)',
    'Chiều (13h30 - 17h30)',
    'Tối (17h30 - 20h30)',
    'Linh hoạt trong ngày',
  ],
};

function makeItem(
  stt: number,
  name: string,
  category: (typeof TET_CATEGORIES)[number],
  unit: string,
  preorderK: number,
  tetK: number,
  emoji: string,
  _description = '',
  variants?: TetMenuItem['variants']
): TetMenuItem {
  return {
    id: `TET_${String(stt).padStart(2, '0')}`,
    stt,
    name,
    category,
    unit,
    preorderPrice: preorderK * 1000,
    tetPrice: tetK * 1000,
    description: '',
    imageUrl: '',
    emoji,
    variants,
    isActive: true,
    isSoldOut: false,
  };
}

const CAT_TRADITIONAL = TET_CATEGORIES[0];
const CAT_SNACK = TET_CATEGORIES[1];
const CAT_EURASIA = TET_CATEGORIES[2];
const CAT_HOTPOT = TET_CATEGORIES[3];
const CAT_DRIED = TET_CATEGORIES[4];
const CAT_SWEETS = TET_CATEGORIES[5];

export const INITIAL_TET_MENU_2027: TetMenuItem[] = [
  // MÓN CỔ TRUYỀN – BÀY CỖ, THẮP HƯƠNG (1–26)
  makeItem(1, 'Bánh chưng Bờ đậu Thái Nguyên', CAT_TRADITIONAL, 'Chiếc 1,2kg', 130, 140, '🎋', 'Đặc sản Bờ Đậu Thái Nguyên gói chắc tay, dẻo thơm, nhân đậu thịt truyền thống.'),
  makeItem(
    2,
    'Bánh chưng Cao Bằng nhân truyền thống',
    CAT_TRADITIONAL,
    '1,2-1,4kg',
    160,
    170,
    '🎋',
    'Gạo nếp nương Cao Bằng dẻo thơm. Có tùy chọn thêm nhiều thịt (+30K).',
    [
      { id: 'standard', label: 'Tiêu chuẩn (1,2-1,4kg)', preorderPrice: 160000, tetPrice: 170000 },
      { id: 'extra_meat', label: 'Thêm thịt (+30K)', preorderPrice: 190000, tetPrice: 200000 },
    ]
  ),
  makeItem(
    3,
    'Bánh chưng Cao Bằng nhân mật thịt',
    CAT_TRADITIONAL,
    '1,3-1,5kg',
    170,
    180,
    '🎋',
    'Nhân thịt ướp mật mía thơm ngậy chuẩn vị Cao Bằng. Có tùy chọn thêm thịt (+30K).',
    [
      { id: 'standard', label: 'Tiêu chuẩn (1,3-1,5kg)', preorderPrice: 170000, tetPrice: 180000 },
      { id: 'extra_meat', label: 'Thêm thịt (+30K)', preorderPrice: 200000, tetPrice: 210000 },
    ]
  ),
  makeItem(4, 'Gà ri ủ muối', CAT_TRADITIONAL, '1,1 – 1,2kg', 260, 280, '🐓', 'Gà ri da vàng giòn, thịt chắc ngọt, tiện bày cỗ thắp hương hoặc chặt đãi khách.'),
  makeItem(5, 'Gà quay ngũ vị', CAT_TRADITIONAL, 'Con 1,5kg', 320, 340, '🍗', 'Gà tẩm ướp ngũ vị quay thơm nức, da óng đẹp, đóng gói sẵn.'),
  makeItem(6, 'Nem rán ăn vã (nem sống)', CAT_TRADITIONAL, 'Hộp 10c', 70, 80, '🥢', 'Nem gói sẵn đầy đặn nhân truyền thống, khách chỉ việc chiên giòn nóng hổi.'),
  makeItem(7, 'Măng nứa tép khô xào sẵn', CAT_TRADITIONAL, 'Hộp 900g', 160, 170, '🍲', 'Măng nứa tép non đã ninh mềm và xào ngấm vị, tiện nấu canh hoặc làm cỗ nhanh gọn.'),
  makeItem(8, 'Mọc nấm hương băm tay (chín sẵn)', CAT_TRADITIONAL, 'Hộp 500g', 140, 150, '🥣', 'Mọc giòn sần sật, thơm nấm hương, đã hấp chín sẵn chỉ việc thả lẩu/canh măng.'),
  makeItem(9, 'Dạ dày quay ngũ vị kèm sốt chấm', CAT_TRADITIONAL, 'Cái 300g', 155, 165, '🍖', 'Dạ dày xử lý sạch, quay thơm giòn không hôi, kèm nước sốt chấm pha sẵn.'),
  makeItem(10, 'Chim câu nhồi thịt tần thuốc Bắc', CAT_TRADITIONAL, 'Con', 175, 185, '🍲', 'Chim bồ câu béo mềm nhồi thịt nấm hương mộc nhĩ, hầm vị thuốc Bắc bổ dưỡng.'),
  makeItem(11, 'Chim câu quay sơ', CAT_TRADITIONAL, 'Con', 160, 170, '🍗', ''),
  makeItem(12, 'Set bò sốt tiêu đen kèm bánh bao', CAT_TRADITIONAL, 'Set', 155, 165, '🥩', 'Bò thăn mềm thấm sốt tiêu đen đậm đà, ăn kèm bánh bao chiên/hấp tiện lợi.'),
  makeItem(13, 'Khoai tây ta chiên sơ', CAT_TRADITIONAL, 'Hộp 1kg', 95, 105, '🍟', 'Khoai tây ta bở thơm đã chiên sơ, bảo quản ngăn đá dùng cực tiện ngày Tết.'),
  makeItem(14, 'Khoai lang kén', CAT_TRADITIONAL, 'Gói 500g', 45, 50, '🍠', 'Khoai lang kén bùi béo thơm mùi cốt dừa, rán lên giòn ngoài dẻo trong.'),
  makeItem(15, 'Chả cốm mọc non', CAT_TRADITIONAL, 'Gói 500g', 110, 120, '🍡', 'Chả cốm dẻo thơm mùi cốm non và mọc tươi, ít bột, ăn cực cuốn.'),
  makeItem(16, 'Chả cá rô phi', CAT_TRADITIONAL, 'Gói 500g', 90, 100, '🐟', 'Chả cá rô phi dai ngọt tự nhiên, thơm hành thì là.'),
  makeItem(17, 'Chả sụn non', CAT_TRADITIONAL, 'Gói 500g', 120, 130, '🥩', 'Chả giò sống trộn sụn non băm giòn sần sật.'),
  makeItem(18, 'Chả nấm tươi', CAT_TRADITIONAL, 'Gói 500g', 120, 130, '🍄', 'Thơm ngọt vị nấm tự nhiên, thanh đạm dễ ăn trong mâm cỗ Tết.'),
  makeItem(19, 'Chả mỡ nướng (chả cháy)', CAT_TRADITIONAL, 'Gói 500g', 130, 140, '🥓', 'Chả mỡ nướng vàng ruộm, mềm mọng không bị khô bã.'),
  makeItem(20, 'Hành muối chanh leo', CAT_TRADITIONAL, 'Lọ 900g', 85, 95, '🧄', 'Hành củ muối chua ngọt thanh mát hương chanh leo, giải ngán đồ Tết cực đỉnh.'),
  makeItem(21, 'Sốt trộn nộm chua ngọt', CAT_TRADITIONAL, 'Chai 500ml', 65, 70, '🥣', 'Nước sốt pha sẵn chuẩn tỷ lệ chua cay mặn ngọt, rưới là có ngay đĩa nộm giòn ngon.'),
  makeItem(22, 'Gia vị trộn gà xé phay vị Vinh', CAT_TRADITIONAL, 'Hộp 200g', 65, 70, '🧂', 'Gia vị trộn gà xé phay chuẩn vị Vinh, thơm lừng lá chanh hành tiêu.'),
  makeItem(23, 'Bóng bì sơ chế sẵn', CAT_TRADITIONAL, 'Hộp', 110, 115, '🍲', 'Bóng bì đã tẩy gừng rượu sạch thơm, rã đông nấu canh bóng thập cẩm ngay.'),
  makeItem(24, 'Cốt bún thang, mỳ vằn thắn', CAT_TRADITIONAL, '500ml', 80, 90, '🍜', 'Nước dùng cô đặc ninh từ xương gà tôm khô, pha loãng ra là có nồi nước dùng ngọt thanh.'),
  makeItem(25, 'Mắm tép chưng thịt', CAT_TRADITIONAL, '500g', 225, 235, '🫙', 'Thịt nạc vai giòn chưng mắm tép Ba Làng đậm đà, ăn cơm nóng hoặc xôi trắng cực hao.'),
  makeItem(
    26,
    'Hành ta Kinh Môn phi giòn',
    CAT_TRADITIONAL,
    '200/300g',
    70,
    80,
    '🧅',
    'Hành Kinh Môn thái mỏng phi vàng giòn rụm, thơm nức dùng cho xôi, bánh cuốn, miến.',
    [
      { id: '200g', label: 'Hũ 200g', preorderPrice: 70000, tetPrice: 80000 },
      { id: '300g', label: 'Hũ 300g', preorderPrice: 100000, tetPrice: 110000 },
    ]
  ),

  // MÓN LAI RAI TỤ TẬP (27–42)
  makeItem(27, 'Nem bùi Bắc Ninh', CAT_SNACK, 'Cái 200g', 40, 45, '🌿', 'Nem thính bùi ngậy đặc sản Bắc Ninh, ăn kèm lá sung tương ớt.'),
  makeItem(28, 'Tai heo cuộn lưỡi phay tiêu', CAT_SNACK, 'Cái', 280, 300, '🥓', 'Tai heo giòn sần sật cuộn lưỡi lợn ướp tiêu hạt thơm lừng, cắt khoanh đãi khách cực đẹp.'),
  makeItem(29, 'Chân gà ta rút xương ngâm sả ớt', CAT_SNACK, 'Túi 10c', 115, 125, '🌶️', 'Chân gà ta rút xương giòn sần sật ngấm vị chua cay sả quất tắc.'),
  makeItem(30, 'Jambong heo muối', CAT_SNACK, 'Cây 500g', 150, 160, '🍖', 'Thịt chân giò muối ướp thảo mộc, thái lát mỏng bày đĩa khai vị hoặc kẹp bánh mì.'),
  makeItem(31, 'Jambong bò muối', CAT_SNACK, 'Cây 500g', 210, 220, '🥩', 'Bắp bò muối đậm vị, vân đẹp không bị bở, thích hợp làm đồ nhắm ngày Tết.'),
  makeItem(32, 'Bò dần xuyên tiêu kèm sốt chấm', CAT_SNACK, 'Khay 200g', 165, 175, '🥩', 'Bắp bò dần mềm đậm vị xuyên tiêu tê nhẹ, tặng kèm sốt chấm đặc biệt.'),
  makeItem(33, 'Lạp xường gác bếp Cao Bằng', CAT_SNACK, 'Túi 500g', 165, 175, '🌭', 'Lạp xường nạc vai thơm mùi mắc khén gừng núi và khói mía Cao Bằng.'),
  makeItem(34, 'Ba chỉ hun mía Cao Bằng', CAT_SNACK, 'Túi 500g', 215, 225, '🥓', 'Ba chỉ hun khói bã mía da giòn vàng, thịt thơm ngọt không ngấy.'),
  makeItem(35, 'Trâu gác bếp Cao Bằng', CAT_SNACK, 'Gói 200g', 200, 210, '🥩', 'Thịt trâu gác bếp thớ dài ngọt đậm, thơm vị mắc khén hạt dổi.'),
  makeItem(36, 'Nem chua rán đặc biệt (kèm ớt chấm)', CAT_SNACK, 'Hộp 500g', 95, 105, '🍟', 'Nem chua rán nhà làm nhiều thịt, rán lên dẻo ngọt, tặng kèm tương ớt.'),
  makeItem(37, 'Tương ớt chấm nem chua, mực nướng', CAT_SNACK, 'Chai 300ml', 45, 50, '🌶️', 'Tương ớt truyền thống nhà làm cay thơm chuẩn hàng quán Hà Nội.'),
  makeItem(
    38,
    'Heo xé tỏi giòn',
    CAT_SNACK,
    '200g/500g',
    115,
    130,
    '🥓',
    'Khô heo cháy tỏi giòn tan thơm nức, đồ ăn vặt số 1 ngày Tết.',
    [
      { id: '200g', label: 'Gói 200g', preorderPrice: 115000, tetPrice: 130000 },
      { id: '500g', label: 'Gói 500g', preorderPrice: 270000, tetPrice: 290000 },
    ]
  ),
  makeItem(39, 'Xúc xích cốm', CAT_SNACK, 'Túi 500g', 110, 120, '🌭', 'Xúc xích tươi hòa quyện cùng cốm xanh dẻo thơm, các bé cực kỳ yêu thích.'),
  makeItem(40, 'Lườn ngỗng Nga hun khói', CAT_SNACK, 'Kg', 170, 180, '🍗', 'Lườn ngỗng Nga áp chảo giòn da, thịt hồng mềm mọng không bị khô.'),
  makeItem(41, 'Pate Hải Phòng Khánh Nạp', CAT_SNACK, 'Hộp 500g', 110, 115, '🥪', 'Pate béo ngậy chuẩn vị Hải Phòng, kẹp bánh mì hoặc ăn cùng xôi cực ngon.'),
  makeItem(42, 'Ức gà nấu chậm mix 5 vị', CAT_SNACK, 'Kg', 180, 190, '🥗', 'Ức gà sous-vide mềm ẩm 5 vị tiện lợi, tốt cho sức khỏe ngày Tết.'),

  // MÓN ÂU – Á (43–53)
  makeItem(43, 'Phomai que', CAT_EURASIA, 'Hộp', 70, 80, '🧀', 'Phomai mozzarella kéo sợi béo ngậy bọc vỏ chiên xù giòn rụm.'),
  makeItem(
    44,
    'Pizza chảo sâu size 16cm (4 vị: bò, gà, tôm, 4 cheeses)',
    CAT_EURASIA,
    'Cái',
    75,
    85,
    '🍕',
    'Pizza đế chảo sâu nhân ngập phô mai size 16cm, nướng 8 phút là ăn ngay.',
    [
      { id: 'bo', label: 'Vị Bò', preorderPrice: 75000, tetPrice: 85000 },
      { id: 'ga', label: 'Vị Gà', preorderPrice: 75000, tetPrice: 85000 },
      { id: 'tom', label: 'Vị Tôm', preorderPrice: 75000, tetPrice: 85000 },
      { id: '4cheeses', label: 'Vị 4 Cheeses', preorderPrice: 75000, tetPrice: 85000 },
    ]
  ),
  makeItem(45, 'Sốt kem nấm cô đặc', CAT_EURASIA, 'Hộp 310g', 80, 90, '🥣', 'Sốt kem tươi nấm thơm béo chuẩn vị Ý, trộn mỳ spaghetti hoặc nấu súp trong 3 phút.'),
  makeItem(46, 'Sốt bò bằm phomai', CAT_EURASIA, 'Hộp 600g', 135, 145, '🍝', 'Sốt bò bằm cà chua hầm nhừ phủ phô mai, khẩu phần 3-4 người ăn thoải mái.'),
  makeItem(47, 'Mỳ spaghetti tươi', CAT_EURASIA, 'Túi 200g', 20, 25, '🍝', 'Sợi mỳ tươi mềm dai, luộc chỉ 3-4 phút ăn kèm sốt kem nấm/bò bằm.'),
  makeItem(48, 'Sủi cảo thịt', CAT_EURASIA, 'Hộp 30 viên', 70, 80, '🥟', 'Vỏ mỏng mềm, nhân thịt rau củ mọng nước, hấp/chiên/thả lẩu đều ngon.'),
  makeItem(49, 'Sủi cảo tôm thịt', CAT_EURASIA, 'Hộp 30 viên', 90, 100, '🥟', 'Nhân tôm tươi nguyên con kết hợp thịt ngọt thơm.'),
  makeItem(50, 'Mỳ vằn thắn tươi', CAT_EURASIA, 'Bó 500g', 45, 50, '🍜', 'Sợi mỳ trứng tươi dai sần sật không bở nát.'),
  makeItem(51, 'Dimsum mix vị', CAT_EURASIA, 'Set 21 viên', 105, 115, '🥟', 'Set 21 viên dimsum đủ màu đủ vị tôm thịt trứng muối, hấp 8 phút là có bữa sáng sang xịn.'),
  makeItem(52, 'Bánh bao kim sa trứng muối', CAT_EURASIA, 'Hộp 6c', 85, 95, '🥐', 'Vỏ bánh mềm xốp, nhân trứng muối tan chảy béo ngậy.'),
  makeItem(53, 'Lươn Nhật nướng sốt kabayaki', CAT_EURASIA, 'Con 200g', 145, 150, '🍱', 'Lươn Nhật rút xương nướng sốt teriyaki đậm đà, làm nóng ăn kèm cơm trắng.'),

  // MÓN NƯỚNG – LẨU (54–65)
  makeItem(54, 'Nầm nướng ướp sẵn (tặng sốt chấm)', CAT_HOTPOT, '500g', 190, 200, '🔥', 'Nầm bò giòn sần sật tẩm ướp đậm vị sẵn, tặng kèm sốt chấm chao/me.'),
  makeItem(55, 'Bò haidilao nướng ướp sẵn (tặng sốt chấm)', CAT_HOTPOT, '500g', 200, 210, '🥩', 'Thịt bò ướp gia vị Haidilao mềm mọng thơm nức, nướng chảo hoặc bếp than cực tiện.'),
  makeItem(56, 'Lõi vai bò vân tuyết Aukobe', CAT_HOTPOT, 'Kg', 385, 390, '🥩', 'Lõi vai bò vân mỡ đều đẹp, mềm tan, thích hợp nhúng lẩu hoặc làm bít tết/nướng.'),
  makeItem(57, 'Set riêu cua nguyên chất (Hộp riêu + 4,5 lít nước riêu)', CAT_HOTPOT, 'Set', 400, 420, '🦀', 'Gạch cua đồng xào thơm kèm 4,5 lít nước riêu chuẩn vị bún riêu/lẩu riêu cua đồng.'),
  makeItem(58, 'Set lươn khô nguyên chất (tặng nước cốt, ớt chưng)', CAT_HOTPOT, 'Set 250g', 400, 410, '🍲', 'Lươn đồng khô giòn rụm kèm nước cốt xương lươn ninh kỹ và ớt chưng Nghệ An.'),
  makeItem(59, 'Cốt lẩu Thái tomyum', CAT_HOTPOT, 'Lọ', 110, 120, '🍲', 'Cốt lẩu chua cay thơm lừng sả riềng lá chanh chuẩn vị Thái.'),
  makeItem(60, 'Cốt phở Bò truyền thống', CAT_HOTPOT, 'Lọ', 110, 120, '🍜', 'Cốt nước dùng phở bò ninh xương thảo mộc, nấu nhanh nồi phở sáng ngày Tết.'),
  makeItem(61, 'Cốt phở Gà truyền thống', CAT_HOTPOT, 'Lọ', 110, 120, '🍜', 'Cốt nước dùng phở gà thanh ngọt thơm mùi quế hồi nướng.'),
  makeItem(62, 'Đậu hũ phomai EB', CAT_HOTPOT, 'Gói 500g', 105, 110, '🧀', 'Đậu hũ hải sản nhân phô mai tan chảy EB chính hãng, thả lẩu hoặc chiên cực ngon.'),
  makeItem(63, 'Lẩu cháo chim cấp đông', CAT_HOTPOT, 'Set', 580, 590, '🍲', 'Set lẩu cháo chim câu hầm sánh ngọt cấp đông giữ trọn vị, giải rượu giải ngán ngày Tết.'),
  makeItem(64, 'Mọc nấm hương mộc nhĩ (mọc sống)', CAT_HOTPOT, 'Hộp 500g', 125, 135, '🥣', 'Mọc sống dẻo dai thơm nấm hương mộc nhĩ, dùng viên thả lẩu hoặc nấu canh.'),
  makeItem(65, 'Mọc cua Huế', CAT_HOTPOT, '500g', 130, 140, '🦀', 'Mọc cua gạch Huế thơm ngậy, thả lẩu riêu hoặc nấu bún bò Huế chuẩn bài.'),

  // ĐỒ KHÔ (66–72)
  makeItem(66, 'Nấm hương rừng Cao Bằng (xiên que)', CAT_DRIED, '500g', 160, 170, '🍄', 'Nấm hương rừng tự nhiên xiên que truyền thống Cao Bằng, cánh mỏng thơm nức.'),
  makeItem(67, 'Nấm hương rừng Cao Bằng', CAT_DRIED, '500g', 175, 185, '🍄', 'Nấm hương rừng tuyển chọn tai dày đẹp, mùi thơm đặc trưng núi rừng.'),
  makeItem(68, 'Mộc nhĩ rừng Cao Bằng', CAT_DRIED, '500g', 100, 110, '🌿', 'Mộc nhĩ rừng tai dày giòn ngọt, nở đều không bị nhũn.'),
  makeItem(69, 'Măng khô Cao Bằng', CAT_DRIED, '500g', 180, 190, '🎋', 'Măng nứa/măng vầu phơi nắng tự nhiên không hóa chất, ninh chân giò cực ngon.'),
  makeItem(70, 'Gạo nếp ong Trùng Khánh', CAT_DRIED, '1kg', 75, 85, '🌾', 'Đặc sản nếp ong Trùng Khánh hạt tròn dẻo thơm nức dùng gói bánh chưng hoặc đồ xôi.'),
  makeItem(71, 'Miến dong phia đén Cao Bằng', CAT_DRIED, 'Túi 1 kg', 135, 145, '🍜', 'Miến dong Phia Đén 100% tinh bột dong riềng, sợi dai trong không bị nát khi nấu lại.'),
  makeItem(72, 'Trám đen bỏ hạt ỏm sẵn', CAT_DRIED, 'Hộp 500g', 110, 120, '🫒', 'Trám đen nếp bùi béo đã bỏ hạt ỏm sẵn, chỉ việc kho thịt ba chỉ hoặc nấu xôi trám.'),

  // BÁNH KẸO – OMAI (73–79)
  makeItem(73, 'Hoa quả sấy thập cẩm Tề Hùng', CAT_SWEETS, 'Túi 500g', 85, 90, '🍍', 'Trái cây sấy giòn tự nhiên thương hiệu Tề Hùng giòn rụm ít ngọt.'),
  makeItem(74, 'Mứt dừa viên ngũ sắc', CAT_SWEETS, '500g', 140, 150, '🥥', 'Mứt dừa non cắt viên 5 màu tự nhiên dẻo thơm ít đường tiếp khách.'),
  makeItem(75, 'Cookie dừa sấy', CAT_SWEETS, 'Lọ 200g', 95, 100, '🍪', 'Bánh quy dừa nướng giòn tan thơm lừng bơ sữa.'),
  makeItem(76, 'Omai khô mix vị', CAT_SWEETS, '400g', 95, 100, '🍑', 'Ô mai mận xí muội gừng trần bì mix đủ vị chua cay mặn ngọt.'),
  makeItem(77, 'Omai ướt mix vị', CAT_SWEETS, '400g', 85, 95, '🍒', 'Ô mai mơ/mận xào gừng dẻo thơm cay ấm cổ họng.'),
  makeItem(78, 'Bánh lạc vừng đen táo đỏ (ăn kiêng)', CAT_SWEETS, '500g', 140, 150, '🥜', 'Bánh hạt dinh dưỡng không đường tinh luyện, giòn bùi hợp người ăn kiêng & người lớn tuổi.'),
  makeItem(79, 'Set trà cam sả quế', CAT_SWEETS, 'Set', 195, 200, '🍊', 'Trà thảo mộc cam vàng sả quế thanh nhiệt thơm dịu nhâm nhi cùng mứt Tết.'),
];
