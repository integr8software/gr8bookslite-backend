import { Controller, Get, Param, Query, SetMetadata } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { IS_PUBLIC_KEY, Public } from '../../common/decorators/public.decorator';
import { AddressService } from './address.service';
import { AddressAutocompleteQueryDto } from './dto/address-autocomplete-query.dto';
import { BarangayListQueryDto } from './dto/barangay-list-query.dto';

@Public()
@SkipThrottle()
@ApiTags('Address')
@Controller({
  version: '1',
})
export class AddressController {
  constructor(private readonly addressService: AddressService) {}

  @Get('regions')
  @ApiOperation({ summary: 'List regions' })
  @ApiOkResponse({ description: 'Regions retrieved.' })
  listRegions() {
    return this.addressService.listRegions();
  }

  @Get('regions/:regionCode')
  @ApiOperation({ summary: 'Get region by code' })
  @ApiOkResponse({ description: 'Region retrieved.' })
  getRegion(@Param('regionCode') regionCode: string) {
    return this.addressService.getRegion(regionCode);
  }

  @Get('regions/:regionCode/provinces')
  @ApiOperation({ summary: 'List provinces for a region' })
  @ApiOkResponse({ description: 'Region provinces retrieved.' })
  listRegionProvinces(@Param('regionCode') regionCode: string) {
    return this.addressService.listProvinces(regionCode);
  }

  @Get('regions/:regionCode/districts')
  @ApiOperation({ summary: 'List districts for a region' })
  @ApiParam({ name: 'regionCode' })
  @ApiOkResponse({ description: 'Region districts retrieved.' })
  listRegionDistricts() {
    return this.addressService.emptyDistricts();
  }

  @Get('regions/:regionCode/cities')
  @ApiOperation({ summary: 'List cities for a region' })
  @ApiOkResponse({ description: 'Region cities retrieved.' })
  listRegionCities(@Param('regionCode') regionCode: string) {
    return this.addressService.listCityMunicipalities({ regionCode });
  }

  @Get('regions/:regionCode/municipalities')
  @ApiOperation({ summary: 'List municipalities for a region' })
  @ApiOkResponse({ description: 'Region municipalities retrieved.' })
  listRegionMunicipalities(@Param('regionCode') regionCode: string) {
    return this.addressService.listCityMunicipalities({ regionCode });
  }

  @Get('regions/:regionCode/cities-municipalities')
  @ApiOperation({ summary: 'List cities and municipalities for a region' })
  @ApiOkResponse({ description: 'Region cities and municipalities retrieved.' })
  listRegionCitiesMunicipalities(@Param('regionCode') regionCode: string) {
    return this.addressService.listCityMunicipalities({ regionCode });
  }

  @Get('regions/:regionCode/sub-municipalities')
  @ApiOperation({ summary: 'List sub-municipalities for a region' })
  @ApiParam({ name: 'regionCode' })
  @ApiOkResponse({ description: 'Region sub-municipalities retrieved.' })
  listRegionSubMunicipalities() {
    return this.addressService.emptySubMunicipalities();
  }

  @Get('regions/:regionCode/barangays')
  @ApiOperation({ summary: 'List barangays for a region' })
  @ApiOkResponse({ description: 'Region barangays retrieved.' })
  listRegionBarangays(@Param('regionCode') regionCode: string) {
    return this.addressService.listBarangays({ regionCode });
  }

  @Get('provinces')
  @ApiOperation({ summary: 'List provinces' })
  @ApiOkResponse({ description: 'Provinces retrieved.' })
  listProvinces() {
    return this.addressService.listProvinces();
  }

  @Get('provinces/:provinceCode')
  @ApiOperation({ summary: 'Get province by code' })
  @ApiOkResponse({ description: 'Province retrieved.' })
  getProvince(@Param('provinceCode') provinceCode: string) {
    return this.addressService.getProvince(provinceCode);
  }

  @Get('provinces/:provinceCode/cities')
  @ApiOperation({ summary: 'List cities for a province' })
  @ApiOkResponse({ description: 'Province cities retrieved.' })
  listProvinceCities(@Param('provinceCode') provinceCode: string) {
    return this.addressService.listCityMunicipalities({ provinceCode });
  }

  @Get('provinces/:provinceCode/municipalities')
  @ApiOperation({ summary: 'List municipalities for a province' })
  @ApiOkResponse({ description: 'Province municipalities retrieved.' })
  listProvinceMunicipalities(@Param('provinceCode') provinceCode: string) {
    return this.addressService.listCityMunicipalities({ provinceCode });
  }

  @Get('provinces/:provinceCode/cities-municipalities')
  @ApiOperation({ summary: 'List cities and municipalities for a province' })
  @ApiOkResponse({ description: 'Province cities and municipalities retrieved.' })
  listProvinceCitiesMunicipalities(@Param('provinceCode') provinceCode: string) {
    return this.addressService.listCityMunicipalities({ provinceCode });
  }

  @Get('provinces/:provinceCode/sub-municipalities')
  @ApiOperation({ summary: 'List sub-municipalities for a province' })
  @ApiParam({ name: 'provinceCode' })
  @ApiOkResponse({ description: 'Province sub-municipalities retrieved.' })
  listProvinceSubMunicipalities() {
    return this.addressService.emptySubMunicipalities();
  }

  @Get('provinces/:provinceCode/barangays')
  @ApiOperation({ summary: 'List barangays for a province' })
  @ApiOkResponse({ description: 'Province barangays retrieved.' })
  listProvinceBarangays(@Param('provinceCode') provinceCode: string) {
    return this.addressService.listBarangays({ provinceCode });
  }

  @Get('cities-municipalities')
  @ApiOperation({ summary: 'List cities and municipalities' })
  @ApiOkResponse({ description: 'Cities and municipalities retrieved.' })
  listCitiesMunicipalities() {
    return this.addressService.listCityMunicipalities({});
  }

  @Get('cities-municipalities/:cityMunicipalityCode')
  @ApiOperation({ summary: 'Get city or municipality by code' })
  @ApiOkResponse({ description: 'City or municipality retrieved.' })
  getCityMunicipality(@Param('cityMunicipalityCode') cityMunicipalityCode: string) {
    return this.addressService.getCityMunicipality(cityMunicipalityCode);
  }

  @Get('cities-municipalities/:cityMunicipalityCode/barangays')
  @ApiOperation({ summary: 'List barangays for a city or municipality' })
  @ApiOkResponse({ description: 'City or municipality barangays retrieved.' })
  listCityMunicipalityBarangays(@Param('cityMunicipalityCode') cityMunicipalityCode: string) {
    return this.addressService.listBarangays({ cityMunicipalityCode });
  }

  @Get('barangays')
  @ApiOperation({ summary: 'List barangays' })
  @ApiOkResponse({ description: 'Barangays retrieved.' })
  listBarangays(@Query() query: BarangayListQueryDto) {
    return this.addressService.listBarangays(query);
  }

  @Get('address/autocomplete')
  @SetMetadata(IS_PUBLIC_KEY, false)
  @SkipThrottle({ default: false })
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Search address autocomplete suggestions' })
  @ApiOkResponse({ description: 'Address autocomplete suggestions retrieved.' })
  listAutocomplete(@Query() query: AddressAutocompleteQueryDto) {
    return this.addressService.listAutocomplete(query);
  }
}
