import 'package:flutter/foundation.dart';

bool isCoarsePointerDeviceImpl() =>
    defaultTargetPlatform == TargetPlatform.iOS ||
    defaultTargetPlatform == TargetPlatform.android;
