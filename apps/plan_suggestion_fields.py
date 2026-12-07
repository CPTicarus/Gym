from collections.abc import Mapping

from rest_framework import serializers


class SuggestionObjectSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if isinstance(data, Mapping) and data.keys() - self.fields.keys():
            raise serializers.ValidationError("Unknown field in the plan suggestion.")
        return super().to_internal_value(data)


class SuggestionIntegerField(serializers.IntegerField):
    def to_internal_value(self, data):
        if type(data) is not int:
            self.fail("invalid")
        return data
