import { useEffect, useState } from "react";
import cls from "./SseTestPage.module.css";
import { tryParseJSON } from "../lib/sse";

const DEFAULT_ENDPOINT = "/api/v1/jobs/stream";

type TableEvent = {
  jobId?: string;
  seq?: number;
  ts?: string;
  data?: unknown;
  event?: string;
  receivedAt: string;
};

const COLOR_PALETTE: Array<{ background: string; foreground: string }> = [
  { background: 'hsl(174 73% 63%)', foreground: 'hsl(174 82% 10%)' },
  { background: 'hsl(34 73% 63%)', foreground: 'hsl(35 82% 10%)' },
  { background: 'hsl(354 73% 63%)', foreground: 'hsl(354 82% 10%)' },
  { background: 'hsl(88 73% 63%)', foreground: 'hsl(88 82% 10%)' },
  { background: 'hsl(264 73% 63%)', foreground: 'hsl(264 82% 10%)' },
  { background: 'hsl(66 73% 63%)', foreground: 'hsl(66 82% 10%)' },
  { background: 'hsl(33 73% 63%)', foreground: 'hsl(33 82% 10%)' },
  { background: 'hsl(203 73% 63%)', foreground: 'hsl(203 82% 10%)' },
  { background: 'hsl(241 73% 63%)', foreground: 'hsl(242 82% 10%)' },
  { background: 'hsl(141 73% 63%)', foreground: 'hsl(142 82% 10%)' },
  { background: 'hsl(108 73% 63%)', foreground: 'hsl(108 82% 10%)' },
  { background: 'hsl(233 73% 63%)', foreground: 'hsl(233 82% 10%)' },
  { background: 'hsl(215 73% 63%)', foreground: 'hsl(215 82% 10%)' },
  { background: 'hsl(84 73% 63%)', foreground: 'hsl(84 82% 10%)' },
  { background: 'hsl(286 73% 63%)', foreground: 'hsl(286 82% 10%)' },
  { background: 'hsl(104 73% 63%)', foreground: 'hsl(104 82% 10%)' },
  { background: 'hsl(158 73% 63%)', foreground: 'hsl(159 82% 10%)' },
  { background: 'hsl(303 73% 63%)', foreground: 'hsl(303 82% 10%)' },
  { background: 'hsl(193 73% 63%)', foreground: 'hsl(193 82% 10%)' },
  { background: 'hsl(94 73% 63%)', foreground: 'hsl(93 82% 10%)' },
  { background: 'hsl(201 73% 63%)', foreground: 'hsl(200 82% 10%)' },
  { background: 'hsl(230 73% 63%)', foreground: 'hsl(230 82% 10%)' },
  { background: 'hsl(168 73% 63%)', foreground: 'hsl(168 82% 10%)' },
  { background: 'hsl(279 73% 63%)', foreground: 'hsl(280 82% 10%)' },
  { background: 'hsl(310 73% 63%)', foreground: 'hsl(310 82% 10%)' },
  { background: 'hsl(32 73% 63%)', foreground: 'hsl(32 82% 10%)' },
  { background: 'hsl(208 73% 63%)', foreground: 'hsl(208 82% 10%)' },
  { background: 'hsl(102 73% 63%)', foreground: 'hsl(103 82% 10%)' },
  { background: 'hsl(333 73% 63%)', foreground: 'hsl(332 82% 10%)' },
  { background: 'hsl(46 73% 63%)', foreground: 'hsl(46 82% 10%)' },
  { background: 'hsl(313 73% 63%)', foreground: 'hsl(313 82% 10%)' },
  { background: 'hsl(30 73% 63%)', foreground: 'hsl(31 82% 10%)' },
  { background: 'hsl(191 73% 63%)', foreground: 'hsl(191 82% 10%)' },
  { background: 'hsl(2 73% 63%)', foreground: 'hsl(2 82% 10%)' },
  { background: 'hsl(205 73% 63%)', foreground: 'hsl(204 82% 10%)' },
  { background: 'hsl(336 73% 63%)', foreground: 'hsl(336 82% 10%)' },
  { background: 'hsl(226 73% 63%)', foreground: 'hsl(226 82% 10%)' },
  { background: 'hsl(136 73% 63%)', foreground: 'hsl(136 82% 10%)' },
  { background: 'hsl(330 73% 63%)', foreground: 'hsl(330 82% 10%)' },
  { background: 'hsl(326 73% 63%)', foreground: 'hsl(326 82% 10%)' },
  { background: 'hsl(74 73% 63%)', foreground: 'hsl(74 82% 10%)' },
  { background: 'hsl(19 73% 63%)', foreground: 'hsl(19 82% 10%)' },
  { background: 'hsl(118 73% 63%)', foreground: 'hsl(117 82% 10%)' },
  { background: 'hsl(15 73% 63%)', foreground: 'hsl(15 82% 10%)' },
  { background: 'hsl(36 73% 63%)', foreground: 'hsl(36 82% 10%)' },
  { background: 'hsl(147 73% 63%)', foreground: 'hsl(147 82% 10%)' },
  { background: 'hsl(122 73% 63%)', foreground: 'hsl(122 82% 10%)' },
  { background: 'hsl(178 73% 63%)', foreground: 'hsl(178 82% 10%)' },
  { background: 'hsl(185 73% 63%)', foreground: 'hsl(185 82% 10%)' },
  { background: 'hsl(332 73% 63%)', foreground: 'hsl(331 82% 10%)' },
  { background: 'hsl(63 73% 63%)', foreground: 'hsl(63 82% 10%)' },
  { background: 'hsl(261 73% 63%)', foreground: 'hsl(262 82% 10%)' },
  { background: 'hsl(209 73% 63%)', foreground: 'hsl(210 82% 10%)' },
  { background: 'hsl(244 73% 63%)', foreground: 'hsl(245 82% 10%)' },
  { background: 'hsl(293 73% 63%)', foreground: 'hsl(293 82% 10%)' },
  { background: 'hsl(327 73% 63%)', foreground: 'hsl(327 82% 10%)' },
  { background: 'hsl(170 73% 63%)', foreground: 'hsl(169 82% 10%)' },
  { background: 'hsl(176 73% 63%)', foreground: 'hsl(177 82% 10%)' },
  { background: 'hsl(1 73% 63%)', foreground: 'hsl(1 82% 10%)' },
  { background: 'hsl(357 73% 63%)', foreground: 'hsl(357 82% 10%)' },
  { background: 'hsl(116 73% 63%)', foreground: 'hsl(116 82% 10%)' },
  { background: 'hsl(218 73% 63%)', foreground: 'hsl(217 82% 10%)' },
  { background: 'hsl(181 73% 63%)', foreground: 'hsl(181 82% 10%)' },
  { background: 'hsl(67 73% 63%)', foreground: 'hsl(67 82% 10%)' },
  { background: 'hsl(301 73% 63%)', foreground: 'hsl(301 82% 10%)' },
  { background: 'hsl(23 73% 63%)', foreground: 'hsl(23 82% 10%)' },
  { background: 'hsl(54 73% 63%)', foreground: 'hsl(54 82% 10%)' },
  { background: 'hsl(115 73% 63%)', foreground: 'hsl(114 82% 10%)' },
  { background: 'hsl(39 73% 63%)', foreground: 'hsl(39 82% 10%)' },
  { background: 'hsl(275 73% 63%)', foreground: 'hsl(275 82% 10%)' },
  { background: 'hsl(3 73% 63%)', foreground: 'hsl(3 82% 10%)' },
  { background: 'hsl(109 73% 63%)', foreground: 'hsl(109 82% 10%)' },
  { background: 'hsl(172 73% 63%)', foreground: 'hsl(173 82% 10%)' },
  { background: 'hsl(163 73% 63%)', foreground: 'hsl(163 82% 10%)' },
  { background: 'hsl(119 73% 63%)', foreground: 'hsl(120 82% 10%)' },
  { background: 'hsl(353 73% 63%)', foreground: 'hsl(353 82% 10%)' },
  { background: 'hsl(216 73% 63%)', foreground: 'hsl(216 82% 10%)' },
  { background: 'hsl(73 73% 63%)', foreground: 'hsl(73 82% 10%)' },
  { background: 'hsl(22 73% 63%)', foreground: 'hsl(22 82% 10%)' },
  { background: 'hsl(270 73% 63%)', foreground: 'hsl(270 82% 10%)' },
  { background: 'hsl(166 73% 63%)', foreground: 'hsl(166 82% 10%)' },
  { background: 'hsl(184 73% 63%)', foreground: 'hsl(183 82% 10%)' },
  { background: 'hsl(42 73% 63%)', foreground: 'hsl(41 82% 10%)' },
  { background: 'hsl(175 73% 63%)', foreground: 'hsl(176 82% 10%)' },
  { background: 'hsl(236 73% 63%)', foreground: 'hsl(236 82% 10%)' },
  { background: 'hsl(143 73% 63%)', foreground: 'hsl(143 82% 10%)' },
  { background: 'hsl(25 73% 63%)', foreground: 'hsl(24 82% 10%)' },
  { background: 'hsl(26 73% 63%)', foreground: 'hsl(27 82% 10%)' },
  { background: 'hsl(351 73% 63%)', foreground: 'hsl(350 82% 10%)' },
  { background: 'hsl(302 73% 63%)', foreground: 'hsl(302 82% 10%)' },
  { background: 'hsl(213 73% 63%)', foreground: 'hsl(213 82% 10%)' },
  { background: 'hsl(253 73% 63%)', foreground: 'hsl(253 82% 10%)' },
  { background: 'hsl(93 73% 63%)', foreground: 'hsl(92 82% 10%)' },
  { background: 'hsl(153 73% 63%)', foreground: 'hsl(153 82% 10%)' },
  { background: 'hsl(96 73% 63%)', foreground: 'hsl(96 82% 10%)' },
  { background: 'hsl(322 73% 63%)', foreground: 'hsl(322 82% 10%)' },
  { background: 'hsl(53 73% 63%)', foreground: 'hsl(53 82% 10%)' },
  { background: 'hsl(187 73% 63%)', foreground: 'hsl(186 82% 10%)' },
  { background: 'hsl(8 73% 63%)', foreground: 'hsl(9 82% 10%)' },
  { background: 'hsl(247 73% 63%)', foreground: 'hsl(247 82% 10%)' },
  { background: 'hsl(160 73% 63%)', foreground: 'hsl(160 82% 10%)' },
  { background: 'hsl(101 73% 63%)', foreground: 'hsl(101 82% 10%)' },
  { background: 'hsl(255 73% 63%)', foreground: 'hsl(255 82% 10%)' },
  { background: 'hsl(27 73% 63%)', foreground: 'hsl(28 82% 10%)' },
  { background: 'hsl(237 73% 63%)', foreground: 'hsl(237 82% 10%)' },
  { background: 'hsl(268 73% 63%)', foreground: 'hsl(268 82% 10%)' },
  { background: 'hsl(306 73% 63%)', foreground: 'hsl(306 82% 10%)' },
  { background: 'hsl(227 73% 63%)', foreground: 'hsl(228 82% 10%)' },
  { background: 'hsl(69 73% 63%)', foreground: 'hsl(69 82% 10%)' },
  { background: 'hsl(297 73% 63%)', foreground: 'hsl(298 82% 10%)' },
  { background: 'hsl(133 73% 63%)', foreground: 'hsl(133 82% 10%)' },
  { background: 'hsl(95 73% 63%)', foreground: 'hsl(95 82% 10%)' },
  { background: 'hsl(329 73% 63%)', foreground: 'hsl(328 82% 10%)' },
  { background: 'hsl(340 73% 63%)', foreground: 'hsl(340 82% 10%)' },
  { background: 'hsl(44 73% 63%)', foreground: 'hsl(45 82% 10%)' },
  { background: 'hsl(123 73% 63%)', foreground: 'hsl(123 82% 10%)' },
  { background: 'hsl(290 73% 63%)', foreground: 'hsl(290 82% 10%)' },
  { background: 'hsl(265 73% 63%)', foreground: 'hsl(266 82% 10%)' },
  { background: 'hsl(86 73% 63%)', foreground: 'hsl(86 82% 10%)' },
  { background: 'hsl(87 73% 63%)', foreground: 'hsl(87 82% 10%)' },
  { background: 'hsl(64 73% 63%)', foreground: 'hsl(65 82% 10%)' },
  { background: 'hsl(154 73% 63%)', foreground: 'hsl(155 82% 10%)' },
  { background: 'hsl(240 73% 63%)', foreground: 'hsl(240 82% 10%)' },
  { background: 'hsl(18 73% 63%)', foreground: 'hsl(18 82% 10%)' },
  { background: 'hsl(220 73% 63%)', foreground: 'hsl(220 82% 10%)' },
  { background: 'hsl(246 73% 63%)', foreground: 'hsl(246 82% 10%)' },
  { background: 'hsl(134 73% 63%)', foreground: 'hsl(135 82% 10%)' },
  { background: 'hsl(202 73% 63%)', foreground: 'hsl(202 82% 10%)' },
  { background: 'hsl(315 73% 63%)', foreground: 'hsl(314 82% 10%)' },
  { background: 'hsl(137 73% 63%)', foreground: 'hsl(138 82% 10%)' },
  { background: 'hsl(70 73% 63%)', foreground: 'hsl(70 82% 10%)' },
  { background: 'hsl(282 73% 63%)', foreground: 'hsl(283 82% 10%)' },
  { background: 'hsl(341 73% 63%)', foreground: 'hsl(341 82% 10%)' },
  { background: 'hsl(312 73% 63%)', foreground: 'hsl(311 82% 10%)' },
  { background: 'hsl(120 73% 63%)', foreground: 'hsl(121 82% 10%)' },
  { background: 'hsl(144 73% 63%)', foreground: 'hsl(144 82% 10%)' },
  { background: 'hsl(47 73% 63%)', foreground: 'hsl(48 82% 10%)' },
  { background: 'hsl(180 73% 63%)', foreground: 'hsl(180 82% 10%)' },
  { background: 'hsl(98 73% 63%)', foreground: 'hsl(97 82% 10%)' },
  { background: 'hsl(148 73% 63%)', foreground: 'hsl(148 82% 10%)' },
  { background: 'hsl(161 73% 63%)', foreground: 'hsl(161 82% 10%)' },
  { background: 'hsl(288 73% 63%)', foreground: 'hsl(288 82% 10%)' },
  { background: 'hsl(105 73% 63%)', foreground: 'hsl(105 82% 10%)' },
  { background: 'hsl(150 73% 63%)', foreground: 'hsl(150 82% 10%)' },
  { background: 'hsl(257 73% 63%)', foreground: 'hsl(256 82% 10%)' },
  { background: 'hsl(112 73% 63%)', foreground: 'hsl(112 82% 10%)' },
  { background: 'hsl(57 73% 63%)', foreground: 'hsl(57 82% 10%)' },
  { background: 'hsl(9 73% 63%)', foreground: 'hsl(10 82% 10%)' },
  { background: 'hsl(126 73% 63%)', foreground: 'hsl(126 82% 10%)' },
  { background: 'hsl(157 73% 63%)', foreground: 'hsl(157 82% 10%)' },
  { background: 'hsl(280 73% 63%)', foreground: 'hsl(281 82% 10%)' },
  { background: 'hsl(83 73% 63%)', foreground: 'hsl(83 82% 10%)' },
  { background: 'hsl(13 73% 63%)', foreground: 'hsl(14 82% 10%)' },
  { background: 'hsl(139 73% 63%)', foreground: 'hsl(139 82% 10%)' },
  { background: 'hsl(156 73% 63%)', foreground: 'hsl(156 82% 10%)' },
  { background: 'hsl(195 73% 63%)', foreground: 'hsl(195 82% 10%)' },
  { background: 'hsl(165 73% 63%)', foreground: 'hsl(165 82% 10%)' },
  { background: 'hsl(271 73% 63%)', foreground: 'hsl(271 82% 10%)' },
  { background: 'hsl(348 73% 63%)', foreground: 'hsl(348 82% 10%)' },
  { background: 'hsl(346 73% 63%)', foreground: 'hsl(345 82% 10%)' },
  { background: 'hsl(5 73% 63%)', foreground: 'hsl(5 82% 10%)' },
  { background: 'hsl(196 73% 63%)', foreground: 'hsl(196 82% 10%)' },
  { background: 'hsl(49 73% 63%)', foreground: 'hsl(49 82% 10%)' },
  { background: 'hsl(6 73% 63%)', foreground: 'hsl(6 82% 10%)' },
  { background: 'hsl(317 73% 63%)', foreground: 'hsl(318 82% 10%)' },
  { background: 'hsl(272 73% 63%)', foreground: 'hsl(272 82% 10%)' },
  { background: 'hsl(11 73% 63%)', foreground: 'hsl(11 82% 10%)' },
  { background: 'hsl(140 73% 63%)', foreground: 'hsl(140 82% 10%)' },
  { background: 'hsl(80 73% 63%)', foreground: 'hsl(79 82% 10%)' },
  { background: 'hsl(350 73% 63%)', foreground: 'hsl(349 82% 10%)' },
  { background: 'hsl(358 73% 63%)', foreground: 'hsl(358 82% 10%)' },
  { background: 'hsl(285 73% 63%)', foreground: 'hsl(285 82% 10%)' },
  { background: 'hsl(111 73% 63%)', foreground: 'hsl(110 82% 10%)' },
  { background: 'hsl(295 73% 63%)', foreground: 'hsl(294 82% 10%)' },
  { background: 'hsl(106 73% 63%)', foreground: 'hsl(106 82% 10%)' },
  { background: 'hsl(164 73% 63%)', foreground: 'hsl(164 82% 10%)' },
  { background: 'hsl(56 73% 63%)', foreground: 'hsl(56 82% 10%)' },
  { background: 'hsl(308 73% 63%)', foreground: 'hsl(307 82% 10%)' },
  { background: 'hsl(183 73% 63%)', foreground: 'hsl(182 82% 10%)' },
  { background: 'hsl(0 73% 63%)', foreground: 'hsl(0 82% 10%)' },
  { background: 'hsl(344 73% 63%)', foreground: 'hsl(344 82% 10%)' },
  { background: 'hsl(248 73% 63%)', foreground: 'hsl(249 82% 10%)' },
  { background: 'hsl(194 73% 63%)', foreground: 'hsl(194 82% 10%)' },
  { background: 'hsl(319 73% 63%)', foreground: 'hsl(319 82% 10%)' },
  { background: 'hsl(37 73% 63%)', foreground: 'hsl(37 82% 10%)' },
  { background: 'hsl(334 73% 63%)', foreground: 'hsl(335 82% 10%)' },
  { background: 'hsl(58 73% 63%)', foreground: 'hsl(58 82% 10%)' },
  { background: 'hsl(219 73% 63%)', foreground: 'hsl(219 82% 10%)' },
  { background: 'hsl(127 73% 63%)', foreground: 'hsl(127 82% 10%)' },
  { background: 'hsl(60 73% 63%)', foreground: 'hsl(60 82% 10%)' },
  { background: 'hsl(292 73% 63%)', foreground: 'hsl(292 82% 10%)' },
  { background: 'hsl(283 73% 63%)', foreground: 'hsl(284 82% 10%)' },
  { background: 'hsl(263 73% 63%)', foreground: 'hsl(263 82% 10%)' },
  { background: 'hsl(130 73% 63%)', foreground: 'hsl(130 82% 10%)' },
  { background: 'hsl(206 73% 63%)', foreground: 'hsl(206 82% 10%)' },
  { background: 'hsl(50 73% 63%)', foreground: 'hsl(50 82% 10%)' },
  { background: 'hsl(20 73% 63%)', foreground: 'hsl(20 82% 10%)' },
  { background: 'hsl(125 73% 63%)', foreground: 'hsl(125 82% 10%)' },
  { background: 'hsl(299 73% 63%)', foreground: 'hsl(300 82% 10%)' },
  { background: 'hsl(43 73% 63%)', foreground: 'hsl(43 82% 10%)' },
  { background: 'hsl(273 73% 63%)', foreground: 'hsl(273 82% 10%)' },
  { background: 'hsl(323 73% 63%)', foreground: 'hsl(323 82% 10%)' },
  { background: 'hsl(316 73% 63%)', foreground: 'hsl(316 82% 10%)' },
  { background: 'hsl(258 73% 63%)', foreground: 'hsl(258 82% 10%)' },
  { background: 'hsl(289 73% 63%)', foreground: 'hsl(289 82% 10%)' },
  { background: 'hsl(250 73% 63%)', foreground: 'hsl(250 82% 10%)' },
  { background: 'hsl(146 73% 63%)', foreground: 'hsl(146 82% 10%)' },
  { background: 'hsl(199 73% 63%)', foreground: 'hsl(199 82% 10%)' },
  { background: 'hsl(171 73% 63%)', foreground: 'hsl(172 82% 10%)' },
  { background: 'hsl(29 73% 63%)', foreground: 'hsl(30 82% 10%)' },
  { background: 'hsl(113 73% 63%)', foreground: 'hsl(113 82% 10%)' },
  { background: 'hsl(276 73% 63%)', foreground: 'hsl(276 82% 10%)' },
  { background: 'hsl(278 73% 63%)', foreground: 'hsl(279 82% 10%)' },
  { background: 'hsl(254 73% 63%)', foreground: 'hsl(254 82% 10%)' },
  { background: 'hsl(62 73% 63%)', foreground: 'hsl(61 82% 10%)' },
  { background: 'hsl(188 73% 63%)', foreground: 'hsl(187 82% 10%)' },
  { background: 'hsl(225 73% 63%)', foreground: 'hsl(224 82% 10%)' },
  { background: 'hsl(51 73% 63%)', foreground: 'hsl(52 82% 10%)' },
  { background: 'hsl(151 73% 63%)', foreground: 'hsl(151 82% 10%)' },
  { background: 'hsl(12 73% 63%)', foreground: 'hsl(13 82% 10%)' },
  { background: 'hsl(91 73% 63%)', foreground: 'hsl(91 82% 10%)' },
  { background: 'hsl(79 73% 63%)', foreground: 'hsl(78 82% 10%)' },
  { background: 'hsl(211 73% 63%)', foreground: 'hsl(211 82% 10%)' },
  { background: 'hsl(190 73% 63%)', foreground: 'hsl(190 82% 10%)' },
  { background: 'hsl(266 73% 63%)', foreground: 'hsl(267 82% 10%)' },
  { background: 'hsl(212 73% 63%)', foreground: 'hsl(212 82% 10%)' },
  { background: 'hsl(76 73% 63%)', foreground: 'hsl(75 82% 10%)' },
  { background: 'hsl(325 73% 63%)', foreground: 'hsl(324 82% 10%)' },
  { background: 'hsl(71 73% 63%)', foreground: 'hsl(71 82% 10%)' },
  { background: 'hsl(81 73% 63%)', foreground: 'hsl(80 82% 10%)' },
  { background: 'hsl(356 73% 63%)', foreground: 'hsl(356 82% 10%)' },
  { background: 'hsl(343 73% 63%)', foreground: 'hsl(343 82% 10%)' },
  { background: 'hsl(347 73% 63%)', foreground: 'hsl(346 82% 10%)' },
  { background: 'hsl(309 73% 63%)', foreground: 'hsl(309 82% 10%)' },
  { background: 'hsl(239 73% 63%)', foreground: 'hsl(238 82% 10%)' },
  { background: 'hsl(16 73% 63%)', foreground: 'hsl(16 82% 10%)' },
  { background: 'hsl(296 73% 63%)', foreground: 'hsl(296 82% 10%)' },
  { background: 'hsl(229 73% 63%)', foreground: 'hsl(229 82% 10%)' },
  { background: 'hsl(90 73% 63%)', foreground: 'hsl(90 82% 10%)' },
  { background: 'hsl(337 73% 63%)', foreground: 'hsl(337 82% 10%)' },
  { background: 'hsl(198 73% 63%)', foreground: 'hsl(198 82% 10%)' },
  { background: 'hsl(129 73% 63%)', foreground: 'hsl(129 82% 10%)' },
  { background: 'hsl(99 73% 63%)', foreground: 'hsl(99 82% 10%)' },
  { background: 'hsl(305 73% 63%)', foreground: 'hsl(305 82% 10%)' },
  { background: 'hsl(132 73% 63%)', foreground: 'hsl(131 82% 10%)' },
  { background: 'hsl(234 73% 63%)', foreground: 'hsl(234 82% 10%)' },
  { background: 'hsl(320 73% 63%)', foreground: 'hsl(320 82% 10%)' },
  { background: 'hsl(339 73% 63%)', foreground: 'hsl(339 82% 10%)' },
  { background: 'hsl(232 73% 63%)', foreground: 'hsl(232 82% 10%)' },
  { background: 'hsl(223 73% 63%)', foreground: 'hsl(223 82% 10%)' },
  { background: 'hsl(251 73% 63%)', foreground: 'hsl(251 82% 10%)' },
  { background: 'hsl(77 73% 63%)', foreground: 'hsl(76 82% 10%)' },
  { background: 'hsl(222 73% 63%)', foreground: 'hsl(221 82% 10%)' },
  { background: 'hsl(40 73% 63%)', foreground: 'hsl(40 82% 10%)' },
  { background: 'hsl(260 73% 63%)', foreground: 'hsl(260 82% 10%)' },
  { background: 'hsl(243 73% 63%)', foreground: 'hsl(243 82% 10%)' },
];


export default function SseTestPage() {
  const [endpoint, setEndpoint] = useState(DEFAULT_ENDPOINT);
  const [events, setEvents] = useState<TableEvent[]>([]);
  const [eventCount, setEventCount] = useState(0);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>('disconnected');
  const [reconnectAttempts, setReconnectAttempts] = useState(0);
  const [selectedData, setSelectedData] = useState<unknown | null>(null);
  const [showModal, setShowModal] = useState(false);

  // SSE connection with EventSource API
  // 
  // EVENTSOURCE CONTRACT:
  // Backend must send events in this format:
  //   id: 123
  //   event: job.created
  //   data: {"jobId":"abc","status":"pending"}
  //   
  // EventSource behavior:
  //   - onmessage: Only fires for events WITHOUT 'event:' field (or event: message)
  //   - addEventListener: Required for custom event types (job.created, job.completed, etc.)
  //   - onerror: Fires on connection errors, DOES NOT provide error details
  //   - close(): Must manually close connection on unmount
  useEffect(() => {
    let eventSource: EventSource | null = null;
    let reconnectTimeout: number | null = null;
    const maxReconnectAttempts = 10;
    const baseReconnectDelay = 1000; // 1 second

    const connect = (attempt = 0) => {
      try {
        setConnectionStatus('connecting');

        // Create EventSource with credentials
        const es = new EventSource(endpoint, {
          withCredentials: true,
        });
        eventSource = es;

        // Shared event handler for all event types
        const handleEvent = (event: MessageEvent) => {
          setEventCount(prev => prev + 1);
          
          const text = event.data;
          const parsed = text !== undefined ? tryParseJSON(text) : undefined;
          
          setEvents((prev) => [
            {
              jobId: typeof parsed === 'object' && parsed && 'jobId' in parsed ? String(parsed.jobId) : undefined,
              seq: typeof parsed === 'object' && parsed && 'seq' in parsed ? Number(parsed.seq) : undefined,
              ts: typeof parsed === 'object' && parsed && 'ts' in parsed ? String(parsed.ts) : undefined,
              data: typeof parsed === 'object' && parsed && 'data' in parsed ? parsed.data : undefined,
              event: event.type || 'message',
              receivedAt: new Date().toLocaleTimeString(),
            },
            ...prev,
          ]);
        };

        es.onopen = () => {
          setConnectionStatus('connected');
          setReconnectAttempts(0);
        };

        // Handle default 'message' events (events without a custom event type)
        es.onmessage = handleEvent;

        // Handle all custom event types - REQUIRED for events with 'event:' field
        const eventTypes = [
          'job.created', 'job.started', 'job.completed', 'job.failed',
          'bucket.progress', 'bucket.symbol_completed', 'bucket.summary', 'bucket.recommendation'
        ];

        // Register listeners for custom event types
        eventTypes.forEach(eventType => {
          es.addEventListener(eventType, handleEvent);
        });

        es.onerror = (error) => {
          console.error('EventSource error', error);
          setConnectionStatus('error');
          
          // Close current connection
          if (es) {
            es.close();
            eventSource = null;
          }

          // Attempt reconnection with exponential backoff
          if (attempt < maxReconnectAttempts) {
            const delay = baseReconnectDelay * Math.pow(2, attempt);
            setReconnectAttempts(attempt + 1);

            reconnectTimeout = setTimeout(() => {
              connect(attempt + 1);
            }, delay);
          } else {
            console.error('Max reconnection attempts reached');
            setConnectionStatus('disconnected');
          }
        };

      } catch (error) {
        console.error('Failed to create EventSource', error);
        setConnectionStatus('error');
        
        // Attempt reconnection with exponential backoff
        if (attempt < maxReconnectAttempts) {
          const delay = baseReconnectDelay * Math.pow(2, attempt);
          setReconnectAttempts(attempt + 1);

          reconnectTimeout = setTimeout(() => {
            connect(attempt + 1);
          }, delay);
        } else {
          console.error('Max reconnection attempts reached');
          setConnectionStatus('disconnected');
        }
      }
    };

    connect();

    return () => {
      if (eventSource) {
        eventSource.close();
      }
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
      }
    };
  }, [endpoint]);

  return (
    <div className={cls.page}>
      <header className={cls.controls}>
        <label>
          Endpoint
          <input
            type="text"
            value={endpoint}
            onChange={(event) => setEndpoint(event.target.value)}
            style={{ width: "320px", marginLeft: "0.5rem" }}
          />
        </label>
        <div style={{ marginLeft: "1rem", fontWeight: "bold", color: "#007acc" }}>
          Events Received: {eventCount}
        </div>
        <div style={{ marginLeft: "1rem" }}>
          Status: <span style={{
            color: connectionStatus === 'connected' ? '#28a745' :
                   connectionStatus === 'connecting' ? '#ffc107' :
                   connectionStatus === 'error' ? '#dc3545' : '#6c757d',
            fontWeight: 'bold'
          }}>
            {connectionStatus.toUpperCase()}
            {reconnectAttempts > 0 && ` (${reconnectAttempts})`}
          </span>
        </div>
        <button type="button" onClick={() => setEvents([])}>
          Clear
        </button>
      </header>

      <table className={cls.eventTable}>
        <thead>
          <tr>
            <th>Job ID</th>
            <th>Seq</th>
            <th>TS</th>
            <th>Event</th>
            <th>Data</th>
          </tr>
        </thead>
        <tbody>
          {events.length === 0 ? (
            <tr>
              <td colSpan={5}>No events yet. Connect to begin streaming.</td>
            </tr>
          ) : (
            events.map((item, index) => {
              const palette = colorForId(item.jobId);
              const dataStr = item.data ? JSON.stringify(item.data) : '';
              const truncatedData = dataStr.length > 100 ? dataStr.substring(0, 100) + '...' : dataStr;
              return (
                <tr
                  key={`${item.jobId ?? "no-job"}-${item.seq ?? index}`}
                  className={cls.eventRow}
                  style={{ backgroundColor: palette.background, color: palette.foreground }}
                >
                  <td>{item.jobId || "—"}</td>
                  <td>{item.seq ?? "—"}</td>
                  <td>{item.ts || "—"}</td>
                  <td>{item.event || "message"}</td>
                  <td>
                    <span 
                      className={cls.payload} 
                      title={dataStr}
                      onClick={() => { setSelectedData(item.data); setShowModal(true); }}
                      style={{ cursor: 'pointer' }}
                    >
                      {truncatedData}
                    </span>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>

      {showModal && selectedData != null && (
        <div className={cls.modal} onClick={() => setShowModal(false)}>
          <div className={cls.modalContent} onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setShowModal(false)}>Close</button>
            <pre>{JSON.stringify(selectedData, null, 2)}</pre>
          </div>
        </div>
      )}
    </div>
  );
}

function colorForId(id?: string) {
  if (!id) {
    return { background: "transparent", foreground: "inherit" };
  }
  const lastTwo = id.slice(-2);
  const index = parseInt(lastTwo, 16) % 0xff;
  return COLOR_PALETTE[index];
}
